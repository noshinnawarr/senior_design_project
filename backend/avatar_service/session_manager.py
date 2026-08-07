"""
session_manager.py – in-memory conversation state, the turn/time caps, and
the deterministic crisis-keyword safety net (SYSTEM_DESIGN.md §5, §10).
State is not persisted: a backend restart loses any in-progress session,
which is acceptable for a single-user capstone demo (SYSTEM_DESIGN.md §2).
"""

import re
import time
import uuid

from config import (
    CRISIS_KEYWORDS,
    SESSION_MAX_SECONDS,
    SESSION_MAX_TURNS,
    SESSION_WRAPUP_WARNING_TURNS_LEFT,
)

_sessions = {}  # session_id -> session state dict

_CRISIS_PATTERN = re.compile(
    "|".join(re.escape(keyword) for keyword in CRISIS_KEYWORDS), re.IGNORECASE
)


def create_session(system_prompt):
    session_id = str(uuid.uuid4())
    _sessions[session_id] = {
        "messages": [{"role": "system", "content": system_prompt}],
        "turns": 0,
        "started_at": time.monotonic(),
        "wrapup_nudged": False,
        "status": "active",
    }
    return session_id


def get_session(session_id):
    return _sessions.get(session_id)


def end_session(session_id, status="ended_explicit"):
    session = _sessions.get(session_id)
    if session is not None:
        session["status"] = status
    return session


def check_crisis_language(text):
    """Deterministic keyword scan, checked before the transcript reaches the
    LLM. Must never depend on model judgment (SYSTEM_DESIGN.md §5)."""
    return bool(_CRISIS_PATTERN.search(text or ""))


def append_turn(session_id, role, content):
    session = _sessions[session_id]
    session["messages"].append({"role": role, "content": content})
    if role == "user":
        session["turns"] += 1


def time_remaining_s(session_id):
    session = _sessions[session_id]
    elapsed = time.monotonic() - session["started_at"]
    return max(0.0, SESSION_MAX_SECONDS - elapsed)


def turns_remaining(session_id):
    session = _sessions[session_id]
    return max(0, SESSION_MAX_TURNS - session["turns"])


def is_over_limit(session_id):
    return time_remaining_s(session_id) <= 0 or turns_remaining(session_id) <= 0


def maybe_inject_wrapup_nudge(session_id):
    """Injects a one-time system nudge when the session nears its cap, so the
    LLM starts moving toward phase 3 (supportive close) on its own."""
    session = _sessions[session_id]
    if session["wrapup_nudged"]:
        return False

    near_turn_cap = turns_remaining(session_id) <= SESSION_WRAPUP_WARNING_TURNS_LEFT
    time_warning_s = SESSION_MAX_SECONDS * SESSION_WRAPUP_WARNING_TURNS_LEFT / SESSION_MAX_TURNS
    near_time_cap = time_remaining_s(session_id) <= time_warning_s

    if not (near_turn_cap or near_time_cap):
        return False

    session["messages"].append({
        "role": "system",
        "content": (
            "The session is almost over. Start wrapping up warmly in your "
            "next reply: reaffirm the strategy you offered and close "
            "supportively, without abruptly cutting the user off."
        ),
    })
    session["wrapup_nudged"] = True
    return True
