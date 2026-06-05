# Postgres migration (later)

V1 ships on SQLite (`/opt/apps/data/music-billing.db`) to keep the deploy
the same shape as the reimbursements app. Postgres-on-the-shared-RDS is a
future swap when one of these is true: data outgrows a single SQLite file,
we want point-in-time recovery, or multiple consumers need to read the
data. For this app's scale (one family, two kids, ~200 lesson rows/year),
that day may never come.

When it does, here's what changes.

## Decision references

The platform pattern is `~/gateway/docs/decisions/0001-data-platform.md`,
specifically:

- **GW.5** — each tenant creates its own Postgres user + database; uses
  IAM auth (no stored password); tenant's Lambda/EC2-role gets
  `rds-db:connect` scoped to its user.
- **GW.4** — RDS Proxy is currently off; tenants connect direct.

## What we own (the tenant)

Per the "What tenants own" section of 0001-data-platform.md:

1. **A migration SQL file** in this repo: `migrations/0001-init-postgres.sql`
2. **An IAM policy** granting `apps-ec2-role` → `rds-db:connect` on the
   `music_billing_app` Postgres user
3. **App-side wiring**: `DATABASE_URL=postgresql+psycopg://...` env var,
   IAM-token-as-password using `boto3.client("rds").generate_db_auth_token()`

## Step-by-step

### 1. Write the migration SQL

```sql
-- migrations/0001-init-postgres.sql
-- Run from slim as the dbadmin user against the shared RDS instance.

CREATE DATABASE music_billing;
\connect music_billing

-- App-only user. No password — IAM auth via `rds_iam` role.
CREATE USER music_billing_app;
GRANT rds_iam TO music_billing_app;
GRANT CONNECT ON DATABASE music_billing TO music_billing_app;
GRANT USAGE ON SCHEMA public TO music_billing_app;

-- SQLAlchemy will create tables on first run via Base.metadata.create_all,
-- but we need to grant rights before that. Either:
--   (a) Let the app run create_all as dbadmin first, then grant SELECT/INSERT
--       on all tables to music_billing_app, OR
--   (b) Hand-author the DDL here and grant per-table.
-- (a) is simpler for a small schema; we'll do that.

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO music_billing_app;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO music_billing_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT ALL ON TABLES TO music_billing_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT ALL ON SEQUENCES TO music_billing_app;
```

Run it:

```bash
# From operator laptop — fetch master password into env, only for this shell.
SECRET_ARN=$(cd ~/gateway/terraform/data-platform && \
    terraform output -raw master_user_secret_arn)
DBADMIN_PW=$(aws secretsmanager get-secret-value --secret-id "$SECRET_ARN" \
    --query SecretString --output text | jq -r .password)

# SSH to slim and run the SQL. Type the password when prompted.
ssh ec2-user@slim.ksastry.com
psql -h <rds-endpoint> -U dbadmin -d postgres -f migrations/0001-init-postgres.sql
```

### 2. Add the IAM grant for apps-ec2-role

The cleanest place to add this is alongside the other auth-service IAM
policies in `terraform/auth-service/`. Or create a new
`terraform/music-billing/` if you prefer per-app isolation.

```hcl
# In ~/gateway/terraform/auth-service/iam.tf (or a new music-billing project)

data "aws_iam_role" "ec2" { name = "apps-ec2-role" }
data "aws_db_instance" "main" { db_instance_identifier = "data-platform-main" }

# Scoped to JUST the music_billing_app Postgres user on this RDS instance.
resource "aws_iam_role_policy" "apps_rds_music_billing" {
  name = "rds-connect-music-billing"
  role = data.aws_iam_role.ec2.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = "rds-db:connect"
      Resource = "arn:aws:rds-db:${var.aws_region}:${data.aws_caller_identity.current.account_id}:dbuser:${data.aws_db_instance.main.resource_id}/music_billing_app"
    }]
  })
}
```

Apply:

```bash
cd ~/gateway/terraform/auth-service
terraform plan        # should show 1 to add
terraform apply
```

### 3. Wire the app to fetch IAM tokens

Add `boto3` and `psycopg[binary]` to `requirements.txt`. Replace `db.py`'s
engine setup with something that mints a fresh token each connection:

```python
import boto3
from sqlalchemy import create_engine, event

DB_HOST = os.environ["DB_HOST"]         # data-platform output
DB_NAME = "music_billing"
DB_USER = "music_billing_app"
DB_PORT = 5432
AWS_REGION = os.environ.get("AWS_REGION", "us-east-1")

_rds_client = boto3.client("rds", region_name=AWS_REGION)

def _token():
    return _rds_client.generate_db_auth_token(
        DBHostname=DB_HOST, Port=DB_PORT, DBUsername=DB_USER, Region=AWS_REGION,
    )

# psycopg picks up the password via the `password` callable on each connect.
engine = create_engine(
    f"postgresql+psycopg://{DB_USER}@{DB_HOST}:{DB_PORT}/{DB_NAME}",
    connect_args={"sslmode": "require"},
    future=True,
)

@event.listens_for(engine, "do_connect")
def provide_token(dialect, conn_rec, cargs, cparams):
    cparams["password"] = _token()
```

Tokens are valid 15 minutes; SQLAlchemy's connection pool will pick up a
fresh one on each new physical connect.

### 4. Update systemd env

Add to `/opt/apps/.env` (or a per-app env file):

```
DB_HOST=<terraform output db_endpoint from gateway/terraform/data-platform>
AWS_REGION=us-east-1
```

The systemd service already loads `EnvironmentFile=/opt/apps/.env`.

### 5. One-time data migration (if needed)

If we already have data in SQLite, dump and reload:

```bash
# Local
sqlite3 data/music-billing.db .dump > /tmp/dump.sql
# Edit /tmp/dump.sql by hand: drop the CREATE TABLE statements (Postgres
# will have them already), keep the INSERTs, change any SQLite-specific
# syntax. There are only 4 tables; quick.

ssh ec2-user@slim.ksastry.com
psql -h <rds-endpoint> -U music_billing_app -d music_billing -f /tmp/dump.sql
# (IAM auth from slim requires its instance role to have rds-db:connect — by
# default it doesn't. Easier path: scp the dump to your laptop and run psql
# from there, since your laptop's IAM identity already has admin powers.)
```

### 6. Switch the app over

Restart the service. Run a quick smoke test by hitting `/api/state` and
verifying the data is there.

```bash
ssh ec2-user@apps.ksastry.com 'sudo systemctl restart app-music-billing'
curl https://apps.ksastry.com/app/music-billing/api/state | head
```

If anything goes wrong: revert `DATABASE_URL` to the SQLite path in
`/opt/apps/.env`, restart, and the app comes back up on the old data.

## What we explicitly do NOT do

- No RDS Proxy. The platform's GW.4 toggle is off; for this app's
  near-zero concurrency, the Proxy buys nothing.
- No connection pooling sidecar. SQLAlchemy's default pool is fine.
- No multi-region or replica. Single-AZ RDS is the platform default.
