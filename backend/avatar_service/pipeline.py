"""
pipeline.py – orchestrates one conversation turn: STT -> LLM -> TTS -> visemes.
GPU-MIGRATION: this whole chain collapses into a single Moshi call once the
LLM handles audio-in/audio-out natively (see §9).
"""

import session_manager
import stt
import tts
from config import CRISIS_RESPONSE_MESSAGE
from llm_client import get_completion


def run_opening_turn(session_id):
    """No user audio yet — asks the LLM for its opening greeting."""
    session = session_manager.get_session(session_id)
    reply_text = get_completion(session["messages"])
    session_manager.append_turn(session_id, "assistant", reply_text)

    audio_base64, visemes = tts.synthesize(reply_text)
    return {"text": reply_text, "audio_base64": audio_base64, "visemes": visemes}


def run_conversation_turn(session_id, audio_bytes, audio_suffix=".wav"):
    user_text = stt.transcribe(audio_bytes, suffix=audio_suffix)

    if session_manager.check_crisis_language(user_text):
        return _end_with_message(session_id, user_text, CRISIS_RESPONSE_MESSAGE, "ended_crisis_redirect")

    session_manager.append_turn(session_id, "user", user_text)
    session_manager.maybe_inject_wrapup_nudge(session_id)

    session = session_manager.get_session(session_id)
    reply_text = get_completion(session["messages"])
    session_manager.append_turn(session_id, "assistant", reply_text)

    if session_manager.is_over_limit(session_id):
        session_manager.end_session(session_id, status="ended_time_limit")
        session_status = "ended_time_limit"
    else:
        session_status = "active"

    audio_base64, visemes = tts.synthesize(reply_text)
    return {
        "user_text": user_text,
        "text": reply_text,
        "audio_base64": audio_base64,
        "visemes": visemes,
        "session_status": session_status,
    }


def _end_with_message(session_id, user_text, message, status):
    """Bypasses the LLM entirely — used for the crisis safety net, where the
    response must be deterministic (SYSTEM_DESIGN.md §5)."""
    session_manager.end_session(session_id, status=status)
    audio_base64, visemes = tts.synthesize(message)
    return {
        "user_text": user_text,
        "text": message,
        "audio_base64": audio_base64,
        "visemes": visemes,
        "session_status": status,
    }
