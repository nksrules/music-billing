# Music Billing

Calendar-first lesson tracker that produces a month-ahead, trued-up invoice
email each month. Built for one family paying one teacher for weekly lessons
to two kids — see [docs/mockup/Build Prompt.md](docs/mockup/Build%20Prompt.md)
for the full spec.

- **Frontend:** React + Vite, Clay design system. Source in `frontend/`,
  built bundle committed to `static/dist/`.
- **Backend:** Flask + SQLAlchemy. Billing math in `billing.py` (pure,
  unit-tested). DB via SQLite locally; Postgres-on-RDS is a future swap (see
  [docs/postgres-migration.md](docs/postgres-migration.md)).
- **Deploy target:** behind the Sastry Apps gateway at `apps.ksastry.com`.
  Follows `~/gateway/docs/app-guide.md` exactly.

## Repo layout

```
music-billing/
├── app.py              # Flask shell + JSON API
├── billing.py          # Pure billing math (unit-tested)
├── db.py               # SQLAlchemy models + engine
├── seed_demo.py        # One-shot: drop DB, seed spec's worked example
├── requirements.txt
├── tests/              # pytest
├── templates/index.html
├── static/
│   ├── anthropic-theme.css   # fallback copy of gateway shared CSS
│   ├── gateway.css           # fallback copy of gateway shared CSS
│   ├── tokens.css            # Clay design tokens
│   ├── app.css               # app styles
│   └── dist/                 # Vite build output (committed)
├── frontend/                 # Vite + React source
│   ├── package.json
│   ├── vite.config.js
│   └── src/{App,Calendar,Views,Icon,api,util,main}.{jsx,js}
└── data/                     # SQLite DB lives here (gitignored)
```

## Local development

First time:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
(cd frontend && npm install && npm run build)
.venv/bin/python seed_demo.py        # seeds the spec's worked example
```

Run:

```bash
.venv/bin/python app.py              # http://localhost:5050, STANDALONE on
```

Tests:

```bash
.venv/bin/python -m pytest tests/
```

Rebuild the React bundle after frontend changes:

```bash
(cd frontend && npm run build)
```

## Deploy to gateway

Per `~/gateway/docs/admin-guide.md`:

```bash
# On your laptop: commit + push the built bundle along with the source.
git add -A && git commit -m "deploy" && git push

# On the server:
ssh ec2-user@apps.ksastry.com
git clone git@github.com:nksrules/music-billing.git /tmp/music-billing
sudo mv /tmp/music-billing /opt/apps/music-billing
sudo chown -R apps:apps /opt/apps/music-billing
sudo chmod -R g+w /opt/apps/music-billing
git config --global --add safe.directory /opt/apps/music-billing

# Register with the gateway (installs deps, creates systemd service, updates nginx)
sudo bash /opt/apps/gateway/scripts/add-app.sh \
    'Music Billing' music-billing 8011 /opt/apps/music-billing \
    'Family music lesson tracking and invoicing'

# Seed the production DB (one time)
cd /opt/apps/music-billing
DATA_DIR=/opt/apps/data/music-billing \
DATABASE_URL=sqlite:////opt/apps/data/music-billing.db \
/opt/apps/venv/bin/python seed_demo.py     # optional; or start empty
```

Then grant access in the Admin Console at
`https://apps.ksastry.com/admin/users` (Apps button per user).

**Updates after first deploy:**

```bash
ssh ec2-user@apps.ksastry.com \
    "cd /opt/apps/music-billing && git pull && sudo systemctl restart app-music-billing"
```

If `requirements.txt` changes:

```bash
ssh ec2-user@apps.ksastry.com \
    "cd /opt/apps/music-billing && git pull \
     && /opt/apps/venv/bin/pip install -r requirements.txt \
     && sudo systemctl restart app-music-billing"
```

## Database

Default: SQLite at `data/music-billing.db` (local) or
`/opt/apps/data/music-billing.db` (prod, via the systemd service's
`ReadWritePaths=/opt/apps/data`). Override with:

```bash
DATABASE_URL=postgresql+psycopg://... .venv/bin/python app.py
```

See [docs/postgres-migration.md](docs/postgres-migration.md) for the swap
to Postgres on the shared RDS (when scale warrants it).

## Customizing the invoice email

The placeholder wording lives in `billing.py::invoice_email`. Drop the
final copy in there — the live tokens (planned lessons by date,
holiday-skip call-outs, adjustments from prior month, total due) are
already wired in.
