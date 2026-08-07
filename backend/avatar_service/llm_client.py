"""
llm_client.py – thin HTTP client for LM Studio's OpenAI-compatible endpoint.
GPU-MIGRATION: only this file's target changes to point at Moshi's
full-duplex endpoint; every caller keeps working unchanged (see §9).
"""

import requests

from config import LLM_BASE_URL, LLM_MAX_TOKENS, LLM_MODEL, LLM_TEMPERATURE, LLM_TIMEOUT_S

FALLBACK_REPLY = "Sorry, I'm having trouble connecting right now — let's try again in a moment."

_resolved_model = None


def _resolve_model():
    """LM Studio serves models under their file id (e.g. 'qwen2.5-3b-instruct
    .gguf') and 400s on near-miss names — which this client would silently
    swallow as the fallback reply. Resolve the configured name against
    /v1/models by prefix once, then cache it."""
    global _resolved_model
    if _resolved_model:
        return _resolved_model
    try:
        resp = requests.get(f"{LLM_BASE_URL}/models", timeout=10)
        ids = [m.get("id", "") for m in resp.json().get("data", [])]
    except (requests.RequestException, ValueError):
        return LLM_MODEL  # server down — don't cache, retry next call
    match = next((i for i in ids if i == LLM_MODEL or i.startswith(LLM_MODEL)), None)
    _resolved_model = match or LLM_MODEL
    return _resolved_model


def get_completion(messages):
    """messages: OpenAI-style [{role, content}, ...] list. Returns the
    assistant's reply text, or a safe fallback if LM Studio is unreachable."""
    try:
        resp = requests.post(
            f"{LLM_BASE_URL}/chat/completions",
            json={
                "model": _resolve_model(),
                "messages": messages,
                "temperature": LLM_TEMPERATURE,
                "max_tokens": LLM_MAX_TOKENS,
            },
            timeout=LLM_TIMEOUT_S,
        )
        resp.raise_for_status()
    except requests.RequestException:
        return FALLBACK_REPLY

    try:
        return resp.json()["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError, ValueError):
        return FALLBACK_REPLY
