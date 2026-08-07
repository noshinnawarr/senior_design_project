"""
avatar_app.py – Flask API for the MindScroll avatar service (port 5001).
Reads the classifier's history over HTTP only; never imports its code or
touches its database.db directly (SYSTEM_DESIGN.md §7 "Isolation from Sem1").
Requires: LM Studio running locally with an OpenAI-compatible endpoint
(see config.py LLM_BASE_URL).
"""

from flask import Flask, jsonify, request
from flask_cors import CORS

import pipeline
import sem1_client
import session_manager
from config import AVATAR_SERVICE_PORT
from context_injector import build_system_prompt

app = Flask(__name__)
CORS(app)


# ── /api/health ────────────────────────────────────────────────────────────
@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


# ── /api/session/start ───────────────────────────────────────────────────────
@app.route("/api/session/start", methods=["POST"])
def session_start():
    body = request.json or {}
    report = body.get("report") or sem1_client.fetch_latest_report()

    system_prompt = build_system_prompt(report)
    session_id = session_manager.create_session(system_prompt)

    result = pipeline.run_opening_turn(session_id)
    result["session_id"] = session_id
    return jsonify(result)


# ── /api/session/turn/<session_id> ────────────────────────────────────────────
@app.route("/api/session/turn/<session_id>", methods=["POST"])
def session_turn(session_id):
    session = session_manager.get_session(session_id)
    if session is None:
        return jsonify({"error": "unknown session_id"}), 404
    if session["status"] != "active":
        return jsonify({"error": "session already ended", "session_status": session["status"]}), 409

    audio_file = request.files.get("audio")
    if audio_file is None:
        return jsonify({"error": "missing 'audio' file"}), 400

    filename = audio_file.filename or ""
    suffix = "." + filename.rsplit(".", 1)[-1] if "." in filename else ".wav"

    result = pipeline.run_conversation_turn(session_id, audio_file.read(), audio_suffix=suffix)
    return jsonify(result)


# ── /api/session/end/<session_id> ─────────────────────────────────────────────
@app.route("/api/session/end/<session_id>", methods=["POST"])
def session_end(session_id):
    session = session_manager.end_session(session_id, status="ended_explicit")
    if session is None:
        return jsonify({"error": "unknown session_id"}), 404
    return jsonify({"session_id": session_id, "session_status": session["status"]})


if __name__ == "__main__":
    app.run(port=AVATAR_SERVICE_PORT, debug=True)
