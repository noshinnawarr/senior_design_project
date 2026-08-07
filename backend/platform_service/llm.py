"""
llm.py – thin HTTP client for the local LLM server (v2 Stage 2).

The platform service talks to the same LM Studio OpenAI-compatible endpoint
as the avatar service, but through its own wrapper — services never import
each other's code (SYSTEM_DESIGN.md §7). Unlike the avatar's chat client,
callers here need to distinguish "LLM unreachable/failed" from a reply, so
failures return None instead of a canned fallback string.
"""

import json
import logging

import requests

import config

log = logging.getLogger("platform.llm")

_resolved_model = None


def _resolve_model():
    """LM Studio serves models under their file id (e.g. 'qwen2.5-3b-instruct
    .gguf') and rejects near-miss names. Resolve the configured name against
    /v1/models by prefix once, then cache it."""
    global _resolved_model
    if _resolved_model:
        return _resolved_model
    try:
        resp = requests.get(f"{config.LLM_BASE_URL}/models", timeout=10)
        ids = [m.get("id", "") for m in resp.json().get("data", [])]
    except (requests.RequestException, ValueError):
        return config.LLM_MODEL  # server down — don't cache, retry next call
    match = next((i for i in ids if i == config.LLM_MODEL or i.startswith(config.LLM_MODEL)),
                 None)
    if match and match != config.LLM_MODEL:
        log.info("resolved LLM model %r -> %r", config.LLM_MODEL, match)
    _resolved_model = match or config.LLM_MODEL
    return _resolved_model


def get_completion(messages, max_tokens=config.PIPELINE_LLM_MAX_TOKENS,
                   temperature=config.PIPELINE_LLM_TEMPERATURE):
    """messages: OpenAI-style [{role, content}, ...]. Returns the reply text,
    or None if the server is unreachable or the response is malformed."""
    try:
        resp = requests.post(
            f"{config.LLM_BASE_URL}/chat/completions",
            json={
                "model": _resolve_model(),
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            },
            timeout=config.PIPELINE_LLM_TIMEOUT_S,
        )
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()
    except (requests.RequestException, KeyError, IndexError, ValueError) as e:
        log.warning("LLM call failed: %s", e)
        return None


def extract_json(text):
    """Small local models wrap JSON in prose or ```json fences. Pull out the
    outermost {...} object and parse it. Returns a dict, or None."""
    if not text:
        return None
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None
