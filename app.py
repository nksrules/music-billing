"""Music Billing — Flask entry point.

Architecture per gateway/docs/app-guide.md:
- Flask serves a JSON API + one HTML shell.
- React (Vite-built, output in static/dist/) owns the UI and talks to the API.
- Auth comes from the gateway via X-User-* headers; STANDALONE fakes them.
"""

from __future__ import annotations

import dataclasses
import json
import logging
import os
from datetime import date as _date

from flask import Flask, jsonify, render_template, request

import billing as B
from db import (
    Child, Lesson, Payment, Settings, SessionLocal, db_session, init_db, new_lesson_id,
)


app = Flask(__name__, static_folder="static", template_folder="templates")
log = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

STANDALONE = os.environ.get("STANDALONE", "").lower() in ("1", "true", "yes")
APP_SLUG = "music-billing"

init_db()


# ----------------------------------------------------------------- gateway glue

def get_user() -> dict:
    if STANDALONE:
        return {
            "user_id": "0", "username": "local",
            "display_name": "Local User", "role": "admin",
        }
    return {
        "user_id": request.headers.get("X-User-Id"),
        "username": request.headers.get("X-User"),
        "display_name": request.headers.get("X-User-Display"),
        "role": request.headers.get("X-User-Role"),
    }


_HERE = os.path.dirname(os.path.abspath(__file__))
_MANIFEST_PATH = os.path.join(_HERE, "static", "dist", ".vite", "manifest.json")


def _entry_js() -> str:
    """Read Vite's manifest to find the hashed entry filename."""
    try:
        with open(_MANIFEST_PATH) as f:
            manifest = json.load(f)
        return manifest["src/main.jsx"]["file"]
    except (FileNotFoundError, KeyError):
        # Falls back to the un-hashed dev name; templates still render.
        return "assets/main.js"


def render_shell():
    return render_template(
        "index.html",
        user=get_user(),
        standalone=STANDALONE,
        slug=APP_SLUG,
        entry_js=_entry_js(),
    )


# ---------------------------------------------------------------- read helpers

def _settings_dict(s) -> dict:
    row = s.get(Settings, 1)
    return row.to_dict()


def _children_list(s) -> list[dict]:
    return [c.to_dict() for c in s.query(Child).order_by(Child.sort_order).all()]


def _lessons_list(s) -> list[dict]:
    return [l.to_dict() for l in s.query(Lesson).order_by(Lesson.date).all()]


def _payments_list(s) -> list[dict]:
    return [p.to_dict() for p in s.query(Payment).order_by(Payment.month).all()]


# Number of months to auto-fill ahead of (and including) the current month
# whenever /api/state is loaded. Two months of buffer covers "this month" +
# "the month being billed for" + one extra so the user can plan ahead.
MONTHS_AHEAD_TO_AUTOFILL = 2


def _ensure_months_filled(s) -> int:
    """For each month in [current month, +1, ..., +MONTHS_AHEAD_TO_AUTOFILL]:
    if NO plan or skip lessons exist in that month, populate plan rows for
    every default-day weekday × child.

    Idempotency: skipping a month with any existing plan/skip lessons means
    we never undo a user's manual deletes or skips. Makeups don't count —
    they're allowed alongside an unfilled month (rare, but cleanly handled).
    """
    settings = s.get(Settings, 1)
    children = s.query(Child).order_by(Child.sort_order).all()
    today = _date.today().isoformat()
    current_month = today[:7]
    created = 0
    for delta in range(0, MONTHS_AHEAD_TO_AUTOFILL + 1):
        m = B.add_months_key(current_month, delta)
        existing = (
            s.query(Lesson)
            .filter(Lesson.date.like(f"{m}-%"))
            .filter(Lesson.type.in_(("plan", "skip")))
            .count()
        )
        if existing > 0:
            continue
        for date_str in B.weekdays_in_month(m, settings.default_day):
            for c in children:
                s.add(Lesson(
                    id=new_lesson_id(), date=date_str, child_id=c.id,
                    length_min=c.default_len, type="plan",
                ))
                created += 1
    if created:
        s.commit()
        log.info("autofill: created %d lesson rows", created)
    return created


# ----------------------------------------------------------------- HTML routes

@app.route("/")
def index():
    return render_shell()


@app.route("/health")
def health():
    return "ok"


# -------------------------------------------------------------- /api/state GET
# Whole snapshot for first paint. Cheap enough for our scale.

@app.route("/api/state")
def api_state():
    with SessionLocal() as s:
        _ensure_months_filled(s)
        return jsonify({
            "settings": _settings_dict(s),
            "children": _children_list(s),
            "lessons": _lessons_list(s),
            "payments": _payments_list(s),
            "today": _date.today().isoformat(),
            "user": get_user(),
        })


# ------------------------------------------------------------------- settings

@app.route("/api/settings", methods=["PATCH"])
def api_patch_settings():
    body = request.get_json() or {}
    allowed = {"hourly_rate", "default_day", "teacher", "pay_to"}
    with db_session() as s:
        row = s.get(Settings, 1)
        for k in allowed & body.keys():
            setattr(row, k, body[k])
    with SessionLocal() as s:
        return jsonify(_settings_dict(s))


# -------------------------------------------------------------------- children

@app.route("/api/children/<cid>", methods=["PATCH"])
def api_patch_child(cid: str):
    body = request.get_json() or {}
    allowed = {"name", "default_len", "color", "tint", "ink"}
    with db_session() as s:
        c = s.get(Child, cid)
        if c is None:
            return jsonify({"error": "no such child"}), 404
        for k in allowed & body.keys():
            setattr(c, k, body[k])
    with SessionLocal() as s:
        return jsonify(s.get(Child, cid).to_dict())


# --------------------------------------------------------------------- lessons

def _validate_lesson_body(body: dict) -> tuple[dict, int] | None:
    """Return (error_payload, status) if invalid, else None."""
    for k in ("date", "child_id", "length_min", "type"):
        if body.get(k) in (None, ""):
            return {"error": f"missing field: {k}"}, 400
    if body["type"] not in ("plan", "skip", "makeup"):
        return {"error": "type must be plan|skip|makeup"}, 400
    try:
        B.parse_ymd(body["date"])
    except Exception:
        return {"error": "date must be YYYY-MM-DD"}, 400
    try:
        if int(body["length_min"]) <= 0:
            return {"error": "length_min must be > 0"}, 400
    except Exception:
        return {"error": "length_min must be an integer"}, 400
    return None


@app.route("/api/lessons", methods=["POST"])
def api_create_lesson():
    body = request.get_json() or {}
    bad = _validate_lesson_body(body)
    if bad:
        return jsonify(bad[0]), bad[1]
    with db_session() as s:
        if s.get(Child, body["child_id"]) is None:
            return jsonify({"error": "no such child"}), 400
        l = Lesson(
            id=new_lesson_id(),
            date=body["date"],
            child_id=body["child_id"],
            length_min=int(body["length_min"]),
            type=body["type"],
            note=body.get("note") or None,
        )
        s.add(l)
        s.flush()
        out = l.to_dict()
    log.info("lesson.create %s %s %s %s", out["id"], out["date"], out["child_id"], out["type"])
    return jsonify(out), 201


@app.route("/api/lessons/<lid>", methods=["PATCH"])
def api_patch_lesson(lid: str):
    body = request.get_json() or {}
    allowed = {"length_min", "note", "date", "type"}
    with db_session() as s:
        l = s.get(Lesson, lid)
        if l is None:
            return jsonify({"error": "no such lesson"}), 404
        for k in allowed & body.keys():
            setattr(l, k, body[k])
        s.flush()
        out = l.to_dict()
    return jsonify(out)


@app.route("/api/lessons/<lid>", methods=["DELETE"])
def api_delete_lesson(lid: str):
    with db_session() as s:
        l = s.get(Lesson, lid)
        if l is None:
            return jsonify({"error": "no such lesson"}), 404
        s.delete(l)
    log.info("lesson.delete %s", lid)
    return "", 204


@app.route("/api/lessons/skip-toggle", methods=["POST"])
def api_skip_toggle():
    """Toggle a 'skip' row layered on top of a past 'plan' lesson.

    Body: {"plan_id": "Lxxx"} — the plan row to toggle.
    If a matching skip already exists, remove it (restore). Otherwise add one.
    Returns the new authoritative state for that date+child.
    """
    body = request.get_json() or {}
    plan_id = body.get("plan_id")
    if not plan_id:
        return jsonify({"error": "missing field: plan_id"}), 400
    with db_session() as s:
        plan = s.get(Lesson, plan_id)
        if plan is None or plan.type != "plan":
            return jsonify({"error": "plan_id must reference a 'plan' lesson"}), 400
        existing_skip = (
            s.query(Lesson)
            .filter_by(date=plan.date, child_id=plan.child_id, type="skip")
            .first()
        )
        if existing_skip is not None:
            s.delete(existing_skip)
            action = "restored"
        else:
            skip = Lesson(
                id=new_lesson_id(), date=plan.date, child_id=plan.child_id,
                length_min=plan.length_min, type="skip",
                note=body.get("note") or None,
            )
            s.add(skip)
            action = "skipped"
    log.info("lesson.skip_toggle %s → %s", plan_id, action)
    with SessionLocal() as s:
        rows = (
            s.query(Lesson)
            .filter_by(date=plan.date, child_id=plan.child_id)
            .all()
        )
        return jsonify({"action": action, "lessons": [r.to_dict() for r in rows]})


# --------------------------------------------------------------------- invoice

def _invoice_payload(s, month: str) -> dict:
    settings = _settings_dict(s)
    children = _children_list(s)
    lessons = _lessons_list(s)
    inv = B.build_invoice(
        settings=settings, children=children, lessons=lessons, inv_month=month,
    )
    payment = s.get(Payment, month)
    return {
        "inv_month": inv.inv_month,
        "prev_month": inv.prev_month,
        "rate": inv.rate,
        "plan_by_child": [dataclasses.asdict(g) for g in inv.plan_by_child],
        "plan_total": inv.plan_total,
        "holiday_skips": inv.holiday_skips,
        "credits": [dataclasses.asdict(c) for c in inv.credits],
        "credit_total": inv.credit_total,
        "makeups": [dataclasses.asdict(m) for m in inv.makeups],
        "makeup_total": inv.makeup_total,
        "total": inv.total,
        "payment": payment.to_dict() if payment else None,
        "email_body": B.invoice_email(settings=settings, inv=inv),
        "month_label": B.month_label(inv.inv_month),
        "prev_month_label": B.month_label(inv.prev_month),
    }


@app.route("/api/invoice")
def api_invoice():
    month = request.args.get("month", "")
    if not month or len(month) != 7:
        return jsonify({"error": "month=YYYY-MM required"}), 400
    with SessionLocal() as s:
        return jsonify(_invoice_payload(s, month))


# --------------------------------------------------------------------- payment

@app.route("/api/payments/<month>/pay", methods=["POST"])
def api_mark_paid(month: str):
    body = request.get_json() or {}
    with db_session() as s:
        # Recompute the canonical amount server-side so the client can't
        # disagree with the math by accident.
        inv = _invoice_payload(s, month)
        amount = float(body.get("amount", inv["total"]))
        paid_date = body.get("paid_date") or _date.today().isoformat()
        method = body.get("method") or "Zelle"

        existing = s.get(Payment, month)
        if existing is None:
            s.add(Payment(
                month=month, status="paid", amount=amount,
                paid_date=paid_date, method=method,
            ))
        else:
            existing.status = "paid"
            existing.amount = amount
            existing.paid_date = paid_date
            existing.method = method
    log.info("payment.mark_paid %s amount=%s", month, amount)
    with SessionLocal() as s:
        return jsonify(s.get(Payment, month).to_dict())


@app.route("/api/payments/<month>/unpay", methods=["POST"])
def api_mark_due(month: str):
    """Useful for un-doing a paid mark while testing."""
    with db_session() as s:
        p = s.get(Payment, month)
        if p is None:
            s.add(Payment(month=month, status="due"))
        else:
            p.status = "due"
            p.amount = None
            p.paid_date = None
            p.method = None
    with SessionLocal() as s:
        return jsonify(s.get(Payment, month).to_dict())


# --------------------------------------------------------------- error handlers

@app.errorhandler(404)
def not_found(e):
    if request.path.startswith("/api/"):
        return jsonify({"error": "not found"}), 404
    # SPA fallback: any unknown path falls through to the shell.
    return render_shell()


@app.errorhandler(500)
def server_error(e):
    log.error("internal error: %s", e, exc_info=True)
    if request.path.startswith("/api/"):
        return jsonify({"error": "internal server error"}), 500
    return ("Internal server error", 500)


# -------------------------------------------------------------------- entrypoint

if __name__ == "__main__":
    STANDALONE = True  # auto-enable when running via `python3 app.py`
    os.environ["STANDALONE"] = "1"
    app.run(debug=True, port=5050)
