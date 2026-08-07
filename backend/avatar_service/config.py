"""
config.py – central configuration for the avatar service.
Swap-points for the future Moshi GPU migration are marked GPU-MIGRATION
(see SYSTEM_DESIGN.md §9).
"""

import os

# ── Ports / URLs ─────────────────────────────────────────────────────────────
AVATAR_SERVICE_PORT = 5001
CLASSIFIER_SERVICE_URL = os.environ.get("CLASSIFIER_SERVICE_URL", "http://localhost:5000")

# ── LLM (OpenAI-compatible server) ────────────────────────────────────────────
# Defaults target LM Studio's local server. For Ollama instead, set
# LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=qwen2.5:3b-instruct.
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "http://localhost:1234/v1")  # GPU-MIGRATION: point at Moshi
LLM_MODEL = os.environ.get("LLM_MODEL", "qwen2.5-3b-instruct")
LLM_TEMPERATURE = 0.7
LLM_MAX_TOKENS = 220
LLM_TIMEOUT_S = 30

# ── STT (faster-whisper) ───────────────────────────────────────────────────── GPU-MIGRATION: removed, see §9
STT_MODEL_SIZE = "small.en"
STT_DEVICE = "cpu"
STT_COMPUTE_TYPE = "int8"

# ── TTS (Coqui) ──────────────────────────────────────────────────────────────  GPU-MIGRATION: removed, see §9
# vits needs the espeak-ng system package; tacotron2-DDC is a character-based
# fallback that works without it (slightly slower, needs a vocoder download).
TTS_MODEL_NAME = os.environ.get("TTS_MODEL_NAME", "tts_models/en/ljspeech/vits")
TTS_SAMPLE_RATE = 22050

# ── Session limits ────────────────────────────────────────────────────────────
SESSION_MAX_SECONDS = 300  # 5 minutes, sized for Moshi's context window (see §9)
SESSION_MAX_TURNS = 14
SESSION_WRAPUP_WARNING_TURNS_LEFT = 2  # inject a one-time wrap-up nudge this many turns before the cap

# ── Ethical safety net ────────────────────────────────────────────────────────
# Coarse first line of defense, not a substitute for a dedicated crisis
# classifier — flagged honestly in SYSTEM_DESIGN.md §10.
CRISIS_KEYWORDS = [
    "kill myself", "suicide", "suicidal", "end my life", "want to die",
    "hurt myself", "self harm", "self-harm", "no reason to live",
    "better off dead", "can't go on", "cant go on",
]

CRISIS_RESPONSE_MESSAGE = (
    "It sounds like you might be going through something really heavy right now, "
    "and I want to make sure you get support from someone who can actually help. "
    "Please reach out to a crisis line or someone you trust right now — in the US "
    "you can call or text 988 (Suicide & Crisis Lifeline), or if you're outside "
    "the US, please contact your local emergency services or a crisis line where "
    "you are. I'm going to end our chat here so you can focus on reaching out. "
    "You deserve real support."
)

# ── Behavioral pattern -> strategy mapping ────────────────────────────────────
# One evidence-based organizational strategy per classifier label, offered by
# the avatar during the "strategy" phase of the conversation script.
PATTERN_STRATEGIES = {
    "Attentive": (
        "You're already showing solid sustained attention — a good next step is "
        "time-blocking: schedule short, protected focus blocks so this attention "
        "has a consistent home."
    ),
    "Distracted": (
        "A gentle strategy for distraction is the 2-minute rule: when you notice "
        "your attention drifting, name one 2-minute task and do only that, to "
        "rebuild momentum without overwhelm."
    ),
    "Impulsive": (
        "For impulsive scrolling, try an if-then plan: 'If I open this app, then "
        "I set a 5-minute timer first.' It adds one small, deliberate pause "
        "before the habit takes over."
    ),
}
