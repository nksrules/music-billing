"""
SQLAlchemy models + engine setup for the Music Billing app.

One row per child per lesson occurrence (spec §4): a skip is a SEPARATE row
layered on top of the original plan row, not an update — preserves the audit
trail of what was planned vs. what actually happened.

DATABASE_URL controls the backend:
    sqlite:///data/music-billing.db    (default, local + v1 prod)
    postgresql+psycopg://...           (future Postgres-on-RDS swap)
"""

from __future__ import annotations

import os
import secrets
from contextlib import contextmanager
from datetime import datetime

from sqlalchemy import (
    JSON, Column, DateTime, Float, ForeignKey, Integer, String, create_engine, event,
)
from sqlalchemy.orm import DeclarativeBase, Session, relationship, sessionmaker


def default_database_url() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    return f"sqlite:///{os.path.join(here, 'data', 'music-billing.db')}"


DATABASE_URL = os.environ.get("DATABASE_URL", default_database_url())

# SQLite needs check_same_thread=False for Flask's threaded dev server.
_engine_kwargs: dict = {"future": True}
if DATABASE_URL.startswith("sqlite"):
    _engine_kwargs["connect_args"] = {"check_same_thread": False}

engine = create_engine(DATABASE_URL, **_engine_kwargs)


# Enforce foreign keys on SQLite (off by default for legacy reasons).
@event.listens_for(engine, "connect")
def _sqlite_fk_pragma(dbapi_conn, _):
    if DATABASE_URL.startswith("sqlite"):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


class Settings(Base):
    """Singleton row (id=1) holding global billing settings."""
    __tablename__ = "settings"

    id = Column(Integer, primary_key=True, default=1)
    hourly_rate = Column(Float, nullable=False, default=100.0)
    default_day = Column(Integer, nullable=False, default=5)  # JS Sun=0..Sat=6 → Fri
    teacher = Column(String, nullable=False, default="")
    pay_to = Column(String, nullable=False, default="")
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self) -> dict:
        return {
            "hourly_rate": self.hourly_rate,
            "default_day": self.default_day,
            "teacher": self.teacher,
            "pay_to": self.pay_to,
        }


class Child(Base):
    __tablename__ = "children"

    id = Column(String, primary_key=True)          # e.g. 'leela', 'neel'
    name = Column(String, nullable=False)
    default_len = Column(Integer, nullable=False)   # minutes
    color = Column(String, nullable=False)          # hex
    tint = Column(String, nullable=False)
    ink = Column(String, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)

    def to_dict(self) -> dict:
        return {
            "id": self.id, "name": self.name,
            "default_len": self.default_len,
            "color": self.color, "tint": self.tint, "ink": self.ink,
        }


class Lesson(Base):
    """One row per (date, child, occurrence). A skip is a separate row layered
    on top of a plan; a makeup is its own row. See spec §4."""
    __tablename__ = "lessons"

    id = Column(String, primary_key=True)
    date = Column(String, nullable=False, index=True)        # 'YYYY-MM-DD'
    child_id = Column(String, ForeignKey("children.id"), nullable=False, index=True)
    length_min = Column(Integer, nullable=False)
    type = Column(String, nullable=False)                    # 'plan' | 'skip' | 'makeup'
    note = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    child = relationship("Child")

    def to_dict(self) -> dict:
        return {
            "id": self.id, "date": self.date, "child_id": self.child_id,
            "length_min": self.length_min, "type": self.type, "note": self.note,
        }


class Payment(Base):
    """One row per month: status, amount paid, when, how."""
    __tablename__ = "payments"

    month = Column(String, primary_key=True)                 # 'YYYY-MM'
    status = Column(String, nullable=False, default="due")   # 'paid' | 'due'
    amount = Column(Float, nullable=True)
    paid_date = Column(String, nullable=True)                # 'YYYY-MM-DD'
    method = Column(String, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self) -> dict:
        return {
            "month": self.month, "status": self.status,
            "amount": self.amount, "paid_date": self.paid_date,
            "method": self.method,
        }


# ----------------------------------------------------------------- id helpers

def new_lesson_id() -> str:
    return "L" + secrets.token_hex(6)


# ------------------------------------------------------------------ bootstrap

DEFAULT_CHILDREN = [
    {"id": "leela", "name": "Leela", "default_len": 45,
     "color": "#6B73A6", "tint": "#E5E5F0", "ink": "#3E4470", "sort_order": 0},
    {"id": "neel", "name": "Neel", "default_len": 60,
     "color": "#7C8A56", "tint": "#E8EBDC", "ink": "#4C5733", "sort_order": 1},
]

DEFAULT_SETTINGS = {
    "id": 1,
    "hourly_rate": 100.0,
    "default_day": 5,
    "teacher": "",
    "pay_to": "",
}


def init_db(*, seed: bool = True) -> None:
    """Create tables if missing. If `seed` and the settings row is empty, seed
    DEFAULT_SETTINGS + DEFAULT_CHILDREN so the app boots into a usable state."""
    Base.metadata.create_all(engine)
    if not seed:
        return
    with SessionLocal() as s:
        if s.get(Settings, 1) is None:
            s.add(Settings(**DEFAULT_SETTINGS))
        for c in DEFAULT_CHILDREN:
            if s.get(Child, c["id"]) is None:
                s.add(Child(**c))
        s.commit()


# ---------------------------------------------------------------- session ctx

@contextmanager
def db_session():
    s = SessionLocal()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()
