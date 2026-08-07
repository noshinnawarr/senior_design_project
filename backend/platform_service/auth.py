"""
auth.py – token auth for the platform service.

Simple opaque bearer tokens stored in SQLite (CLAUDE.md stage 1: "session
or JWT — keep it simple"). The frontend keeps the token in localStorage
and sends `Authorization: Bearer <token>`.
"""

import secrets
from functools import wraps

from flask import request, jsonify, g
from werkzeug.security import generate_password_hash, check_password_hash

from db import get_db


def create_user(username, password):
    """Returns the new user row, or None if the username is taken."""
    with get_db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO users (username, password_hash) VALUES (?, ?)",
                (username, generate_password_hash(password)),
            )
        except Exception:  # sqlite3.IntegrityError on duplicate username
            return None
        return conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()


def verify_user(username, password):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
    if row and check_password_hash(row["password_hash"], password):
        return row
    return None


def issue_token(user_id):
    token = secrets.token_urlsafe(32)
    with get_db() as conn:
        conn.execute("INSERT INTO tokens (token, user_id) VALUES (?, ?)", (token, user_id))
    return token


def revoke_token(token):
    with get_db() as conn:
        conn.execute("DELETE FROM tokens WHERE token = ?", (token,))


def _user_for_request():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header[len("Bearer "):].strip()
    with get_db() as conn:
        return conn.execute(
            """SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id
               WHERE t.token = ?""",
            (token,),
        ).fetchone()


def login_required(f):
    """Puts the authenticated user row on flask.g.user, else 401s."""
    @wraps(f)
    def wrapper(*args, **kwargs):
        user = _user_for_request()
        if user is None:
            return jsonify({"error": "authentication required"}), 401
        g.user = user
        return f(*args, **kwargs)
    return wrapper
