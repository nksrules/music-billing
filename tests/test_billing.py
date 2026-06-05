"""
Tests for billing.py.

Anchored on the spec's worked example (Build Prompt §5):
    July 2026 invoice, today ≈ Jun 26, 2026:
      • July plan: Leela 4×45m = $300, Neel 4×60m = $400 → plan subtotal $700
        (Jul 3 is a holiday Friday — no lesson, called out)
      • June arrears: Neel skipped Jun 19 (60m) → −$100
                      Neel makeup Jun 23 (60m) → +$100
      • Total due: $700.00
"""
from __future__ import annotations

import pytest

import billing as B


SETTINGS = {
    "hourly_rate": 100,
    "default_day": 5,  # Friday
    "teacher": "Ms. Tanaka",
    "pay_to": "Sora Tanaka",
}

CHILDREN = [
    {"id": "leela", "name": "Leela", "default_len": 45},
    {"id": "neel", "name": "Neel", "default_len": 60},
]


def _seed_lessons() -> list[dict]:
    """Mirror data.jsx seedLessons(): plan every Fri of May/Jun/Jul 2026 for both
    kids, then layer the May/June exceptions and remove the Jul 3 holiday."""
    lessons: list[dict] = []
    next_id = [0]

    def add(date: str, child: str, length: int, type_: str, note: str | None = None) -> None:
        next_id[0] += 1
        lessons.append({
            "id": f"L{next_id[0]}",
            "date": date, "child_id": child,
            "length_min": length, "type": type_, "note": note,
        })

    child_len = {"leela": 45, "neel": 60}
    for key in ("2026-05", "2026-06", "2026-07"):
        for date_str in B.weekdays_in_month(key, 5):
            for c in CHILDREN:
                add(date_str, c["id"], child_len[c["id"]], "plan")

    # May exceptions (arrears for June invoice — already in history)
    add("2026-05-22", "leela", 45, "skip", "Out sick")
    add("2026-05-27", "leela", 45, "makeup", "Makeup for May 22")
    # June exceptions (arrears for July invoice — the live example)
    add("2026-06-19", "neel", 60, "skip", "Family travel")
    add("2026-06-23", "neel", 60, "makeup", "Recital prep, added")
    # July: drop the holiday Friday plan for both kids
    lessons[:] = [l for l in lessons if not (l["date"] == "2026-07-03" and l["type"] == "plan")]

    return lessons


# ----------------------------------------------------------------- date helpers

def test_weekdays_in_month_fridays_july_2026():
    fridays = B.weekdays_in_month("2026-07", 5)
    assert fridays == ["2026-07-03", "2026-07-10", "2026-07-17", "2026-07-24", "2026-07-31"]


def test_add_months_key_wraps():
    assert B.add_months_key("2026-07", -1) == "2026-06"
    assert B.add_months_key("2026-12", 1) == "2027-01"
    assert B.add_months_key("2026-01", -1) == "2025-12"
    assert B.add_months_key("2026-06", 13) == "2027-07"


def test_dow_of_matches_js_convention():
    # 2026-06-26 is a Friday → JS Sun=0..Sat=6 → 5
    assert B.dow_of("2026-06-26") == 5
    assert B.dow_of("2026-06-28") == 0  # Sunday


def test_month_label_and_date_long():
    assert B.month_label("2026-07") == "July 2026"
    assert B.date_long("2026-07-03") == "Jul 3"


# ----------------------------------------------------------------- money utils

def test_money_basic():
    assert B.money(100, 60) == pytest.approx(100.0)
    assert B.money(100, 45) == pytest.approx(75.0)
    assert B.money(120, 30) == pytest.approx(60.0)


def test_fmt_signed_uses_unicode_minus():
    assert B.fmt_signed(-100) == "−$100.00"  # U+2212
    assert B.fmt_signed(75.5) == "$75.50"


# ----------------------------------------------------------- spec worked example

def test_july_2026_total_is_seven_hundred():
    inv = B.build_invoice(
        settings=SETTINGS, children=CHILDREN, lessons=_seed_lessons(),
        inv_month="2026-07",
    )

    # Plan: Leela 4×45m = $300, Neel 4×60m = $400 → $700
    leela = next(g for g in inv.plan_by_child if g.child_id == "leela")
    neel = next(g for g in inv.plan_by_child if g.child_id == "neel")
    assert leela.count == 4 and leela.amount == pytest.approx(300.0)
    assert neel.count == 4 and neel.amount == pytest.approx(400.0)
    assert inv.plan_total == pytest.approx(700.0)

    # June arrears: skip Jun 19 → −$100, makeup Jun 23 → +$100
    assert len(inv.credits) == 1 and inv.credits[0].date == "2026-06-19"
    assert inv.credit_total == pytest.approx(100.0)
    assert len(inv.makeups) == 1 and inv.makeups[0].date == "2026-06-23"
    assert inv.makeup_total == pytest.approx(100.0)

    # Total: 700 − 100 + 100 = 700
    assert inv.total == pytest.approx(700.0)

    # Holiday Friday Jul 3 with no plan → called out
    assert inv.holiday_skips == ["2026-07-03"]


def test_june_2026_invoice_paid_in_full_no_total_yet():
    """June was paid $875 historically (per seed data). Confirm the invoice
    math for June would also produce a real number — exercising the prev-month
    arrears path from May (Leela skip + makeup, which net to zero)."""
    inv = B.build_invoice(
        settings=SETTINGS, children=CHILDREN, lessons=_seed_lessons(),
        inv_month="2026-06",
    )
    # 4 Fridays in June 2026 (5, 12, 19, 26), each child plans all 4 → $700 plan
    assert inv.plan_total == pytest.approx(700.0)
    # May arrears: Leela skip 45m → $75 credit, Leela makeup 45m → $75 charge
    assert inv.credit_total == pytest.approx(75.0)
    assert inv.makeup_total == pytest.approx(75.0)
    assert inv.total == pytest.approx(700.0)


def test_empty_month_yields_zero_total():
    inv = B.build_invoice(
        settings=SETTINGS, children=CHILDREN, lessons=[], inv_month="2026-07",
    )
    assert inv.plan_total == 0
    assert inv.credit_total == 0
    assert inv.makeup_total == 0
    assert inv.total == 0
    # 5 Fridays in July 2026 all flagged as "no lesson"
    assert len(inv.holiday_skips) == 5


def test_all_skip_month_credits_full_plan():
    """If every planned lesson in the prior month was skipped, the credit
    equals the full plan and the invoice for THIS month is plan minus that."""
    lessons = _seed_lessons()
    # Skip every June plan for both kids
    for l in list(lessons):
        if l["type"] == "plan" and B.month_key(l["date"]) == "2026-06":
            lessons.append({
                "id": l["id"] + "_s",
                "date": l["date"], "child_id": l["child_id"],
                "length_min": l["length_min"], "type": "skip", "note": "all out",
            })
    inv = B.build_invoice(
        settings=SETTINGS, children=CHILDREN, lessons=lessons, inv_month="2026-07",
    )
    # 4 Fridays × (Leela $75 + Neel $100) = $700 new skips, PLUS the existing
    # Jun 19 Neel seed skip ($100) → $800 credit. Existing $100 makeup also stands.
    # Net total: 700 plan − 800 credit + 100 makeup = $0.
    assert inv.credit_total == pytest.approx(800.0)
    assert inv.makeup_total == pytest.approx(100.0)
    assert inv.total == pytest.approx(0.0)


# ---------------------------------------------------------------- day_chips

def test_day_chips_layers_skip_on_plan():
    lessons = [
        {"id": "P1", "date": "2026-06-19", "child_id": "neel", "length_min": 60, "type": "plan"},
        {"id": "S1", "date": "2026-06-19", "child_id": "neel", "length_min": 60, "type": "skip", "note": "travel"},
    ]
    chips = B.day_chips(lessons, "2026-06-19")
    assert len(chips) == 1
    assert chips[0].kind == "plan"
    assert chips[0].skip is not None
    assert chips[0].skip["id"] == "S1"
    assert B.chip_status(chips[0], today="2026-06-26") == "skipped"


def test_day_chips_makeup_separate_from_plan():
    lessons = [
        {"id": "P1", "date": "2026-06-23", "child_id": "neel", "length_min": 60, "type": "plan"},
        {"id": "M1", "date": "2026-06-23", "child_id": "neel", "length_min": 60, "type": "makeup"},
    ]
    chips = B.day_chips(lessons, "2026-06-23")
    # Note: the seed never puts both a plan AND a makeup on the same day for
    # the same child — but if it did, day_chips renders them as two chips.
    assert len(chips) == 2
    kinds = sorted(c.kind for c in chips)
    assert kinds == ["makeup", "plan"]


def test_chip_status_past_plan_is_completed():
    lessons = [{"id": "P1", "date": "2026-06-12", "child_id": "leela", "length_min": 45, "type": "plan"}]
    chips = B.day_chips(lessons, "2026-06-12")
    assert B.chip_status(chips[0], today="2026-06-26") == "completed"
    assert B.chip_status(chips[0], today="2026-06-01") == "planned"


# ---------------------------------------------------------------- email body

def test_invoice_email_includes_total_and_callout():
    inv = B.build_invoice(
        settings=SETTINGS, children=CHILDREN, lessons=_seed_lessons(),
        inv_month="2026-07",
    )
    body = B.invoice_email(settings=SETTINGS, inv=inv)
    assert "Ms. Tanaka" in body
    assert "July 2026" in body
    assert "TOTAL DUE: $700.00" in body
    assert "Jul 3" in body  # holiday skip call-out
    assert "Jun 19 Neel skipped" in body
    assert "Jun 23 Neel" in body
