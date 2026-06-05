"""
Pure billing logic for the Music Billing app.

Port of the JS in docs/mockup/app/data.jsx. No I/O, no DB, no Flask — just
inputs in, dataclasses out. Unit-tested against the spec's worked examples.

Money model (spec §5):
    money(lengthMin) = lengthMin / 60 * hourlyRate

For invoice month M:
    planCharge   = Σ money(l)  for l in M    where type='plan'
    skipCredit   = Σ money(l)  for l in M-1  where type='skip'
    makeupCharge = Σ money(l)  for l in M-1  where type='makeup'
    TOTAL DUE    = planCharge − skipCredit + makeupCharge
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date as _date


# ---------------------------------------------------------------- date helpers
# Dates are 'YYYY-MM-DD' strings everywhere (spec §9 — no timezone drift).

def parse_ymd(s: str) -> _date:
    y, m, d = (int(x) for x in s.split("-"))
    return _date(y, m, d)


def ymd(y: int, m: int, d: int) -> str:
    return f"{y:04d}-{m:02d}-{d:02d}"


def month_key(s: str) -> str:
    return s[:7]


def add_months_key(key: str, delta: int) -> str:
    y, m = (int(x) for x in key.split("-"))
    m = m - 1 + delta
    y += m // 12
    m = m % 12
    return f"{y:04d}-{m + 1:02d}"


def dow_of(s: str) -> int:
    # Python: Monday=0..Sunday=6. JS: Sunday=0..Saturday=6.
    # Match the JS/UI convention so settings.defaultDay==5 means Friday.
    return (parse_ymd(s).weekday() + 1) % 7


def weekdays_in_month(key: str, dow: int) -> list[str]:
    """All dates in month `key` falling on weekday `dow` (JS convention, Sun=0)."""
    y, m = (int(x) for x in key.split("-"))
    # last day of month
    if m == 12:
        last = 31
    else:
        last = (_date(y, m + 1, 1) - _date(y, m, 1)).days
    out: list[str] = []
    for d in range(1, last + 1):
        if dow_of(ymd(y, m, d)) == dow:
            out.append(ymd(y, m, d))
    return out


MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]
MONTHS_ABBR = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]
DOW_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def month_label(key: str) -> str:
    y, m = (int(x) for x in key.split("-"))
    return f"{MONTHS[m - 1]} {y}"


def date_long(s: str) -> str:
    d = parse_ymd(s)
    return f"{MONTHS_ABBR[d.month - 1]} {d.day}"


# ----------------------------------------------------------------- money utils

def money(rate: float, length_min: int) -> float:
    return length_min / 60.0 * rate


def fmt(n: float) -> str:
    return f"${n:,.2f}"


def fmt_signed(n: float) -> str:
    # Uses U+2212 (minus sign) to match the mockup.
    return ("−" if n < 0 else "") + f"${abs(n):,.2f}"


# --------------------------------------------------------------- invoice build

@dataclass
class PlanGroup:
    child_id: str
    child_name: str
    lessons: list[dict]            # raw lesson dicts in chronological order
    count: int
    amount: float


@dataclass
class AdjustmentLine:
    """A skip credit or makeup charge for the prior month."""
    id: str
    date: str
    child_id: str
    child_name: str
    length_min: int
    note: str | None
    amount: float


@dataclass
class Invoice:
    inv_month: str
    prev_month: str
    rate: float
    plan_by_child: list[PlanGroup]
    plan_total: float
    holiday_skips: list[str]
    credits: list[AdjustmentLine]
    credit_total: float
    makeups: list[AdjustmentLine]
    makeup_total: float
    total: float


def build_invoice(
    *,
    settings: dict,
    children: list[dict],
    lessons: list[dict],
    inv_month: str,
) -> Invoice:
    """Compute the full invoice breakdown for month `inv_month` (YYYY-MM).

    settings: {'hourly_rate': float, 'default_day': int 0-6, ...}
    children: [{'id': str, 'name': str, 'default_len': int, ...}, ...]
    lessons:  [{'id': str, 'date': 'YYYY-MM-DD', 'child_id': str,
                'length_min': int, 'type': 'plan'|'skip'|'makeup',
                'note': str|None}, ...]
    """
    rate = float(settings["hourly_rate"])
    child_by_id = {c["id"]: c for c in children}
    prev_month = add_months_key(inv_month, -1)

    in_inv = [l for l in lessons if month_key(l["date"]) == inv_month]
    in_prev = [l for l in lessons if month_key(l["date"]) == prev_month]

    # plan rows for this month, grouped by child (in the order children are defined)
    plan_in_month = [l for l in in_inv if l["type"] == "plan"]
    plan_by_child: list[PlanGroup] = []
    for c in children:
        ls = sorted(
            (l for l in plan_in_month if l["child_id"] == c["id"]),
            key=lambda l: l["date"],
        )
        if not ls:
            continue
        amount = sum(money(rate, l["length_min"]) for l in ls)
        plan_by_child.append(PlanGroup(
            child_id=c["id"], child_name=c["name"],
            lessons=ls, count=len(ls), amount=amount,
        ))
    plan_total = sum(g.amount for g in plan_by_child)

    # default-day weekdays this month with no planned lesson → holiday call-outs
    default_dates = weekdays_in_month(inv_month, int(settings["default_day"]))
    planned_dates = {l["date"] for l in plan_in_month}
    holiday_skips = [d for d in default_dates if d not in planned_dates]

    def _adj(l: dict) -> AdjustmentLine:
        c = child_by_id.get(l["child_id"], {"name": l["child_id"]})
        return AdjustmentLine(
            id=l["id"], date=l["date"], child_id=l["child_id"],
            child_name=c["name"], length_min=l["length_min"],
            note=l.get("note"), amount=money(rate, l["length_min"]),
        )

    credits = [_adj(l) for l in in_prev if l["type"] == "skip"]
    credits.sort(key=lambda a: a.date)
    credit_total = sum(c.amount for c in credits)

    makeups = [_adj(l) for l in in_prev if l["type"] == "makeup"]
    makeups.sort(key=lambda a: a.date)
    makeup_total = sum(m.amount for m in makeups)

    total = plan_total - credit_total + makeup_total

    return Invoice(
        inv_month=inv_month, prev_month=prev_month, rate=rate,
        plan_by_child=plan_by_child, plan_total=plan_total,
        holiday_skips=holiday_skips,
        credits=credits, credit_total=credit_total,
        makeups=makeups, makeup_total=makeup_total,
        total=total,
    )


# ------------------------------------------------------------------- day chips
# Used by the calendar grid: merge raw lesson rows into display-ready chips.
# A skipped lesson is a 'plan' row + a 'skip' row layered on top (same child,
# same date). We keep the plan visible (strikethrough in the UI) and attach
# its skip rather than rendering them as separate chips. Mirrors data.jsx.

@dataclass
class DayChip:
    kind: str           # 'plan' or 'makeup'
    entry: dict         # the underlying lesson row (plan or makeup or orphan-skip)
    skip: dict | None   # the skip row layered on top (None if none)
    child_id: str
    length_min: int
    date: str
    orphan: bool = False


def day_chips(lessons: list[dict], date_str: str) -> list[DayChip]:
    all_on = [l for l in lessons if l["date"] == date_str]
    skips = [l for l in all_on if l["type"] == "skip"]
    plans = [l for l in all_on if l["type"] == "plan"]
    makeups = [l for l in all_on if l["type"] == "makeup"]

    used: set[str] = set()
    items: list[DayChip] = []
    for p in plans:
        skip = next(
            (s for s in skips if s["child_id"] == p["child_id"] and s["id"] not in used),
            None,
        )
        if skip:
            used.add(skip["id"])
        items.append(DayChip(
            kind="plan", entry=p, skip=skip,
            child_id=p["child_id"], length_min=p["length_min"], date=date_str,
        ))
    for m in makeups:
        items.append(DayChip(
            kind="makeup", entry=m, skip=None,
            child_id=m["child_id"], length_min=m["length_min"], date=date_str,
        ))
    # orphan skip rows (no surviving plan) — render as a skipped chip too
    for s in skips:
        if s["id"] in used:
            continue
        items.append(DayChip(
            kind="plan", entry=s, skip=s,
            child_id=s["child_id"], length_min=s["length_min"], date=date_str,
            orphan=True,
        ))
    items.sort(key=lambda i: i.child_id)
    return items


def chip_status(item: DayChip, today: str) -> str:
    if item.skip:
        return "skipped"
    if item.kind == "makeup":
        return "makeup"
    return "completed" if item.date < today else "planned"


# ------------------------------------------------------------- invoice email
# Placeholder wording per spec §7. User will supply final copy later;
# we just swap the body of this function.

def invoice_email(*, settings: dict, inv: Invoice) -> str:
    L: list[str] = []
    L.append(f"Hi {settings.get('teacher', '')},")
    L.append("")
    L.append(f"Here is the plan and payment for {month_label(inv.inv_month)}.")
    L.append("")
    L.append(f"PLANNED LESSONS — {month_label(inv.inv_month)}")

    # group all plan lessons by date, then list children on one line per day
    by_date: dict[str, list[dict]] = {}
    for g in inv.plan_by_child:
        for l in g.lessons:
            by_date.setdefault(l["date"], []).append({
                "name": g.child_name,
                "length_min": l["length_min"],
                "amount": money(inv.rate, l["length_min"]),
            })

    for date_str in sorted(by_date):
        parts_sorted = sorted(by_date[date_str], key=lambda k: k["name"])
        parts = [f"{k['name']} {k['length_min']} min ({fmt(k['amount'])})" for k in parts_sorted]
        day_total = sum(k["amount"] for k in parts_sorted)
        L.append(
            f"  • {date_long(date_str)} ({DOW_ABBR[dow_of(date_str)]}) — "
            f"{', '.join(parts)} — {fmt(day_total)}"
        )

    if inv.holiday_skips:
        L.append("")
        L.append("  No lesson on: " + ", ".join(date_long(d) for d in inv.holiday_skips) + " (skipped)")

    L.append(f"  Subtotal (plan): {fmt(inv.plan_total)}")

    if inv.credits or inv.makeups:
        L.append("")
        L.append(f"ADJUSTMENTS FROM {month_label(inv.prev_month).upper()}")
        for c in inv.credits:
            L.append(
                f"  • Credit — {date_long(c.date)} {c.child_name} skipped "
                f"({c.length_min} min): {fmt_signed(-c.amount)}"
            )
        for m in inv.makeups:
            L.append(
                f"  • Makeup — {date_long(m.date)} {m.child_name} "
                f"({m.length_min} min): {fmt(m.amount)}"
            )

    L.append("")
    L.append(f"TOTAL DUE: {fmt(inv.total)}")
    L.append("")
    L.append("Thank you!")
    return "\n".join(L)
