"""Seed the local DB with the spec's worked-example data (Build Prompt §5).

After running this, the calendar lands on a useful state out of the box:
- May/June/July 2026 Fridays planned for both kids
- May 22 Leela skip + May 27 makeup (clears June arrears: $0 net)
- June 19 Neel skip + June 23 makeup (the live July invoice example)
- July 3 holiday Friday has no plan (called out in the invoice)
- April–June 2026 marked paid in history; July marked due

Re-running is idempotent: drops the DB and rebuilds from scratch.
"""
from __future__ import annotations

import os

# Force the local SQLite DB regardless of any DATABASE_URL in the env.
here = os.path.dirname(os.path.abspath(__file__))
os.environ.pop("DATABASE_URL", None)
db_path = os.path.join(here, "data", "music-billing.db")
if os.path.exists(db_path):
    os.remove(db_path)

from db import (  # noqa: E402  imported after env tweak
    Child, Lesson, Payment, SessionLocal, Settings, init_db, new_lesson_id,
)
import billing as B  # noqa: E402


init_db()


with SessionLocal() as s:
    # Settings: keep defaults but fill in the teacher names from the mockup.
    settings = s.get(Settings, 1)
    settings.teacher = "Ms. Tanaka"
    settings.pay_to = "Sora Tanaka"

    # Plan every Friday of May/June/July 2026 for both kids.
    child_len = {"leela": 45, "neel": 60}
    for key in ("2026-05", "2026-06", "2026-07"):
        for date in B.weekdays_in_month(key, 5):
            for cid in ("leela", "neel"):
                s.add(Lesson(
                    id=new_lesson_id(), date=date, child_id=cid,
                    length_min=child_len[cid], type="plan",
                ))

    # May arrears (already paid as part of June invoice — net zero):
    s.add(Lesson(id=new_lesson_id(), date="2026-05-22", child_id="leela",
                 length_min=45, type="skip", note="Out sick"))
    s.add(Lesson(id=new_lesson_id(), date="2026-05-27", child_id="leela",
                 length_min=45, type="makeup", note="Makeup for May 22"))

    # June arrears (the live July example: −$100 + $100 = net $0):
    s.add(Lesson(id=new_lesson_id(), date="2026-06-19", child_id="neel",
                 length_min=60, type="skip", note="Family travel"))
    s.add(Lesson(id=new_lesson_id(), date="2026-06-23", child_id="neel",
                 length_min=60, type="makeup", note="Recital prep"))

    # July holiday Friday: drop the plan rows for Jul 3 (called out in email).
    s.flush()
    jul3_plans = s.query(Lesson).filter_by(date="2026-07-03", type="plan").all()
    for l in jul3_plans:
        s.delete(l)

    # Payment history.
    s.add(Payment(month="2026-04", status="paid", amount=875.0,
                  paid_date="2026-03-29", method="Zelle"))
    s.add(Payment(month="2026-05", status="paid", amount=875.0,
                  paid_date="2026-04-27", method="Zelle"))
    s.add(Payment(month="2026-06", status="paid", amount=875.0,
                  paid_date="2026-05-30", method="Zelle"))
    s.add(Payment(month="2026-07", status="due"))

    s.commit()


# Sanity check.
with SessionLocal() as s:
    settings = s.get(Settings, 1)
    children = [c.to_dict() for c in s.query(Child).order_by(Child.sort_order).all()]
    lessons = [l.to_dict() for l in s.query(Lesson).all()]
    inv = B.build_invoice(
        settings=settings.to_dict(),
        children=children,
        lessons=lessons,
        inv_month="2026-07",
    )
    print(f"Seeded {len(lessons)} lessons.")
    print(f"July 2026 invoice total: ${inv.total:.2f} (expected $700.00)")
    print(f"Holiday call-outs: {inv.holiday_skips}")
    assert abs(inv.total - 700.0) < 1e-6, inv.total
    print("OK")
