"""
sem1_client.py – reads the latest classifier session over HTTP.
Only ever calls the classifier's GET /history endpoint — never imports its
code or touches database.db directly (SYSTEM_DESIGN.md §7 "Isolation from Sem1").
"""

import requests

from config import CLASSIFIER_SERVICE_URL

REQUEST_TIMEOUT_S = 5
TREND_WINDOW = 7


def fetch_latest_report():
    """Returns the most recent classifier session as a report dict, or None
    if the classifier is unreachable or has no history yet."""
    try:
        resp = requests.get(f"{CLASSIFIER_SERVICE_URL}/history", timeout=REQUEST_TIMEOUT_S)
        resp.raise_for_status()
    except requests.RequestException:
        return None

    sessions = resp.json()
    if not sessions:
        return None

    return build_report(sessions)


def build_report(sessions):
    """sessions: classifier /history response, most recent first. Returns the
    report dict context_injector.build_system_prompt() expects."""
    latest = sessions[0]
    trend = sessions[:TREND_WINDOW]

    return {
        "label": latest["label"],
        "confidence": latest["confidence"],
        "watch_ratio": latest["watch_ratio"],
        "date": latest["date"],
        "trend": [{"date": s["date"], "label": s["label"]} for s in trend],
    }
