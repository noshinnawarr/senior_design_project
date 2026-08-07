"""
platform_app.py – Flask API for the MindScroll platform (v2 Stage 1).

Owns accounts, video uploads, the dual feed (For You / Following), and
per-user scrolling-session history. Runs on :5002 alongside the frozen
classifier (:5000) and the avatar service (:5001).

Run:  cd backend/platform_service; python platform_app.py
"""

import os
import uuid

from flask import Flask, request, jsonify, g, send_file, abort
from flask_cors import CORS
from werkzeug.utils import secure_filename

import config
import auth
import media_pipeline
from db import get_db, init_db

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = config.MAX_UPLOAD_MB * 1024 * 1024
CORS(app)

os.makedirs(config.UPLOAD_DIR, exist_ok=True)
init_db()


# ── serializers ──────────────────────────────────────────────────────────────

def _user_json(row):
    return {"id": row["id"], "username": row["username"]}


def _video_json(conn, row, current_user_id):
    like_count = conn.execute(
        "SELECT COUNT(*) c FROM likes WHERE video_id = ?", (row["id"],)
    ).fetchone()["c"]
    liked = conn.execute(
        "SELECT 1 FROM likes WHERE video_id = ? AND user_id = ?",
        (row["id"], current_user_id),
    ).fetchone() is not None
    following = conn.execute(
        "SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?",
        (current_user_id, row["user_id"]),
    ).fetchone() is not None
    return {
        "id": row["id"],
        "caption": row["caption"],
        "created_at": row["created_at"],
        "view_count": row["view_count"],
        "like_count": like_count,
        "liked": liked,
        "uploader": {"id": row["user_id"], "username": row["username"]},
        "following_uploader": following,
        "is_own": row["user_id"] == current_user_id,
        "url": f"/api/videos/{row['id']}/file",
        # Stage 2: 'processing' until the upload-time AI pipeline finishes;
        # quiz_eligible is null until then, then 0/1.
        "status": row["status"],
        "quiz_eligible": None if row["quiz_eligible"] is None else bool(row["quiz_eligible"]),
    }


# ── auth ─────────────────────────────────────────────────────────────────────

@app.route("/api/auth/signup", methods=["POST"])
def signup():
    data = request.json or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not (3 <= len(username) <= 30) or not username.replace("_", "").isalnum():
        return jsonify({"error": "username must be 3-30 letters, digits or _"}), 400
    if len(password) < 6:
        return jsonify({"error": "password must be at least 6 characters"}), 400

    user = auth.create_user(username, password)
    if user is None:
        return jsonify({"error": "username already taken"}), 409
    return jsonify({"token": auth.issue_token(user["id"]), "user": _user_json(user)})


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.json or {}
    user = auth.verify_user((data.get("username") or "").strip(), data.get("password") or "")
    if user is None:
        return jsonify({"error": "invalid username or password"}), 401
    return jsonify({"token": auth.issue_token(user["id"]), "user": _user_json(user)})


@app.route("/api/auth/logout", methods=["POST"])
@auth.login_required
def logout():
    header = request.headers.get("Authorization", "")
    auth.revoke_token(header[len("Bearer "):].strip())
    return jsonify({"ok": True})


@app.route("/api/auth/me", methods=["GET"])
@auth.login_required
def me():
    return jsonify({"user": _user_json(g.user)})


# ── videos ───────────────────────────────────────────────────────────────────

@app.route("/api/videos", methods=["POST"])
@auth.login_required
def upload_video():
    file = request.files.get("file")
    if file is None or file.filename == "":
        return jsonify({"error": "no video file provided"}), 400

    ext = os.path.splitext(secure_filename(file.filename))[1].lower()
    if ext not in config.ALLOWED_VIDEO_EXTENSIONS:
        allowed = ", ".join(sorted(config.ALLOWED_VIDEO_EXTENSIONS))
        return jsonify({"error": f"unsupported format; use one of {allowed}"}), 400

    filename = f"{uuid.uuid4().hex}{ext}"
    file.save(os.path.join(config.UPLOAD_DIR, filename))

    caption = (request.form.get("caption") or "").strip()[:300]
    with get_db() as conn:
        cur = conn.execute(
            """INSERT INTO videos (user_id, filename, caption, status)
               VALUES (?, ?, ?, 'processing')""",
            (g.user["id"], filename, caption),
        )
        row = conn.execute(
            """SELECT v.*, u.username FROM videos v JOIN users u ON u.id = v.user_id
               WHERE v.id = ?""",
            (cur.lastrowid,),
        ).fetchone()
        body = jsonify({"video": _video_json(conn, row, g.user["id"])})
    # enqueue only after the with-block commits, so the worker can see the row
    media_pipeline.enqueue(row["id"])
    return body, 201


@app.route("/api/videos/<int:video_id>", methods=["GET"])
@auth.login_required
def video_detail(video_id):
    """Single video + pipeline results — Upload.jsx polls this while the
    upload-time AI pipeline runs."""
    with get_db() as conn:
        row = conn.execute(
            """SELECT v.*, u.username FROM videos v JOIN users u ON u.id = v.user_id
               WHERE v.id = ?""",
            (video_id,),
        ).fetchone()
        if row is None:
            abort(404)
        body = _video_json(conn, row, g.user["id"])
        body["quiz_question_count"] = conn.execute(
            "SELECT COUNT(*) c FROM quiz_questions WHERE video_id = ?", (video_id,)
        ).fetchone()["c"]
        if row["user_id"] == g.user["id"]:
            body["summary"] = row["summary"]
        return jsonify({"video": body})


@app.route("/api/videos/<int:video_id>/file", methods=["GET"])
def video_file(video_id):
    # Unauthenticated on purpose: <video src> tags can't send Authorization
    # headers. Filenames are unguessable UUIDs and ids expose nothing private.
    with get_db() as conn:
        row = conn.execute("SELECT filename FROM videos WHERE id = ?", (video_id,)).fetchone()
    if row is None:
        abort(404)
    path = os.path.join(config.UPLOAD_DIR, row["filename"])
    if not os.path.isfile(path):
        abort(404)
    # conditional=True enables HTTP Range requests so the player can seek
    return send_file(path, conditional=True)


@app.route("/api/videos/<int:video_id>/like", methods=["POST"])
@auth.login_required
def toggle_like(video_id):
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM videos WHERE id = ?", (video_id,)).fetchone() is None:
            abort(404)
        existing = conn.execute(
            "SELECT 1 FROM likes WHERE user_id = ? AND video_id = ?",
            (g.user["id"], video_id),
        ).fetchone()
        if existing:
            conn.execute("DELETE FROM likes WHERE user_id = ? AND video_id = ?",
                         (g.user["id"], video_id))
        else:
            conn.execute("INSERT INTO likes (user_id, video_id) VALUES (?, ?)",
                         (g.user["id"], video_id))
        count = conn.execute(
            "SELECT COUNT(*) c FROM likes WHERE video_id = ?", (video_id,)
        ).fetchone()["c"]
        return jsonify({"liked": not existing, "like_count": count})


@app.route("/api/videos/<int:video_id>/view", methods=["POST"])
@auth.login_required
def record_view(video_id):
    with get_db() as conn:
        conn.execute("UPDATE videos SET view_count = view_count + 1 WHERE id = ?", (video_id,))
    return jsonify({"ok": True})


# ── follows ──────────────────────────────────────────────────────────────────

@app.route("/api/users/<int:user_id>/follow", methods=["POST"])
@auth.login_required
def toggle_follow(user_id):
    if user_id == g.user["id"]:
        return jsonify({"error": "cannot follow yourself"}), 400
    with get_db() as conn:
        if conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone() is None:
            abort(404)
        existing = conn.execute(
            "SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?",
            (g.user["id"], user_id),
        ).fetchone()
        if existing:
            conn.execute("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?",
                         (g.user["id"], user_id))
        else:
            conn.execute("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)",
                         (g.user["id"], user_id))
        return jsonify({"following": not existing})


# ── feeds ────────────────────────────────────────────────────────────────────

def _feed_page():
    try:
        offset = max(0, int(request.args.get("offset", 0)))
    except ValueError:
        offset = 0
    return config.FEED_PAGE_SIZE, offset


@app.route("/api/feed/foryou", methods=["GET"])
@auth.login_required
def feed_foryou():
    """All users' videos, ordered by a transparent recency/popularity score
    (no recommendation algorithm — explicitly out of scope)."""
    limit, offset = _feed_page()
    with get_db() as conn:
        rows = conn.execute(
            f"""SELECT v.*, u.username,
                       (SELECT COUNT(*) FROM likes l WHERE l.video_id = v.id) AS like_cnt
                FROM videos v JOIN users u ON u.id = v.user_id
                WHERE v.status != 'processing'
                ORDER BY (like_cnt * {config.FORYOU_LIKE_WEIGHT}
                          + v.view_count * {config.FORYOU_VIEW_WEIGHT}
                          - (julianday('now') - julianday(v.created_at))
                            * {config.FORYOU_AGE_PENALTY_PER_DAY}) DESC,
                         v.id DESC
                LIMIT ? OFFSET ?""",
            (limit, offset),
        ).fetchall()
        return jsonify({"videos": [_video_json(conn, r, g.user["id"]) for r in rows]})


@app.route("/api/feed/following", methods=["GET"])
@auth.login_required
def feed_following():
    """Chronological (newest first) from followed users only."""
    limit, offset = _feed_page()
    with get_db() as conn:
        rows = conn.execute(
            """SELECT v.*, u.username
               FROM videos v
               JOIN users u ON u.id = v.user_id
               JOIN follows f ON f.followee_id = v.user_id
               WHERE f.follower_id = ? AND v.status != 'processing'
               ORDER BY v.id DESC
               LIMIT ? OFFSET ?""",
            (g.user["id"], limit, offset),
        ).fetchall()
        return jsonify({"videos": [_video_json(conn, r, g.user["id"]) for r in rows]})


# ── per-user session history ─────────────────────────────────────────────────

@app.route("/api/sessions", methods=["POST"])
@auth.login_required
def record_session():
    """The frontend scores a session with the frozen classifier (:5000
    /predict) and then records the result here, keyed to the account."""
    data = request.json or {}
    label = data.get("label")
    if label not in ("Attentive", "Distracted", "Impulsive"):
        return jsonify({"error": "invalid or missing label"}), 400
    with get_db() as conn:
        conn.execute(
            """INSERT INTO sessions (user_id, label, confidence, watch_ratio, payload)
               VALUES (?, ?, ?, ?, ?)""",
            (
                g.user["id"],
                label,
                int(data.get("confidence", 0)),
                float(data.get("watch_ratio", 0)),
                None if data.get("payload") is None else str(data.get("payload")),
            ),
        )
    return jsonify({"ok": True}), 201


@app.route("/api/sessions", methods=["GET"])
@auth.login_required
def session_history():
    with get_db() as conn:
        rows = conn.execute(
            """SELECT date, label, confidence, watch_ratio FROM sessions
               WHERE user_id = ? ORDER BY id DESC""",
            (g.user["id"],),
        ).fetchall()
    return jsonify([
        {"date": r["date"], "label": r["label"], "confidence": r["confidence"],
         "watch_ratio": round(r["watch_ratio"], 2)}
        for r in rows
    ])


# ── misc ─────────────────────────────────────────────────────────────────────

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "service": "platform"})


@app.errorhandler(413)
def too_large(_e):
    return jsonify({"error": f"file too large (max {config.MAX_UPLOAD_MB} MB)"}), 413


if __name__ == "__main__":
    # Under the debug reloader this module runs twice; only the serving child
    # (WERKZEUG_RUN_MAIN=true) gets the pipeline worker, so uploads are never
    # processed twice.
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true":
        media_pipeline.start_worker()
    app.run(port=config.PLATFORM_SERVICE_PORT, debug=True)
