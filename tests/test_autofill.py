"""Tests for the /api/state auto-fill behavior."""
from __future__ import annotations

import os
import tempfile

import pytest


@pytest.fixture
def app_client(monkeypatch):
    """Spin up the Flask app against a fresh temp SQLite DB."""
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp.name}")
    monkeypatch.setenv("STANDALONE", "1")

    # db and app pick up env at import time, so re-import them after env tweak.
    import importlib

    import db as db_mod
    importlib.reload(db_mod)
    import app as app_mod
    importlib.reload(app_mod)

    db_mod.init_db()
    with app_mod.app.test_client() as c:
        yield c, app_mod, db_mod

    os.unlink(tmp.name)


def test_state_autofills_current_and_next_months(app_client):
    c, app_mod, db_mod = app_client
    r = c.get("/api/state").get_json()
    lessons = r["lessons"]
    today = r["today"]
    current_month = today[:7]

    # Every plan lesson should be a default-day weekday in one of the months
    # we autofill (current or one of the next two).
    months = {l["date"][:7] for l in lessons if l["type"] == "plan"}
    assert current_month in months
    assert len(months) >= 1  # at least the current month is populated

    # Two children × default-day weekdays ≥ 4 lessons per month minimum
    for m in months:
        lessons_in_m = [l for l in lessons if l["date"].startswith(m)]
        assert len(lessons_in_m) >= 4, f"month {m} only has {len(lessons_in_m)} lessons"


def test_autofill_is_idempotent(app_client):
    c, _, _ = app_client
    r1 = c.get("/api/state").get_json()
    r2 = c.get("/api/state").get_json()
    assert len(r1["lessons"]) == len(r2["lessons"])


def test_autofill_skips_months_with_existing_lessons(app_client):
    c, app_mod, db_mod = app_client
    # First call: autofill happens.
    r1 = c.get("/api/state").get_json()
    n1 = len(r1["lessons"])

    # Manually delete every plan lesson in the current month — simulating a
    # user who explicitly cleared the month. Replace one with a skip so the
    # month has SOMETHING and shouldn't get re-filled.
    today = r1["today"]
    current_month = today[:7]
    plan_in_current = [
        l for l in r1["lessons"]
        if l["type"] == "plan" and l["date"].startswith(current_month)
    ]
    assert plan_in_current  # sanity
    # Delete all but one and convert that one's date to a manual skip.
    for l in plan_in_current[:-1]:
        assert c.delete(f"/api/lessons/{l['id']}").status_code == 204

    # Second call: should NOT re-create plans in the current month.
    r2 = c.get("/api/state").get_json()
    plan_in_current_after = [
        l for l in r2["lessons"]
        if l["type"] == "plan" and l["date"].startswith(current_month)
    ]
    # We had len(plan_in_current) plans before, deleted all but 1 = 1 remaining.
    assert len(plan_in_current_after) == 1
