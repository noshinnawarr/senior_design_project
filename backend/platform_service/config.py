"""
config.py – central configuration for the platform service (v2 Stage 1).

The platform service owns accounts, video uploads, and the dual feed.
It is deliberately separate from the frozen classifier (:5000) and the
avatar service (:5001) — see SYSTEM_DESIGN.md.
"""

import os

# ── Ports / URLs ─────────────────────────────────────────────────────────────
PLATFORM_SERVICE_PORT = 5002

# ── Storage ──────────────────────────────────────────────────────────────────
# Uploaded videos must live on D: (the C: drive is nearly full). The project
# itself is on D:, so the default keeps uploads beside the service; override
# with PLATFORM_UPLOAD_DIR to move them elsewhere.
_SERVICE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.environ.get("PLATFORM_UPLOAD_DIR", os.path.join(_SERVICE_DIR, "uploads"))
DB_PATH = os.environ.get("PLATFORM_DB_PATH", os.path.join(_SERVICE_DIR, "platform.db"))

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".m4v"}
MAX_UPLOAD_MB = 200

# ── Upload-time AI pipeline (v2 Stage 2) ─────────────────────────────────────
# All heavy AI work happens once, at upload time — never at scroll time
# (CLAUDE.md stage 2). ffmpeg resolution order: FFMPEG_PATH env var → a real
# ffmpeg on PATH → the static binary bundled with the imageio-ffmpeg package.
def _find_ffmpeg():
    explicit = os.environ.get("FFMPEG_PATH")
    if explicit:
        return explicit
    import shutil
    on_path = shutil.which("ffmpeg")
    if on_path:
        return on_path
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"  # last resort; extraction will fail loudly if absent

FFMPEG_PATH = _find_ffmpeg()

# STT — multilingual "small" (not the avatar's small.en): transcript quality
# matters more than speed here, upload time is not latency-critical, and reels
# may not be in English. Weights download to D: (C: is nearly full).
PIPELINE_STT_MODEL_SIZE = os.environ.get("PIPELINE_STT_MODEL_SIZE", "small")
PIPELINE_STT_DEVICE = "cpu"
PIPELINE_STT_COMPUTE_TYPE = "int8"
WHISPER_CACHE_DIR = os.environ.get("PLATFORM_WHISPER_CACHE", os.path.join(_SERVICE_DIR, "models"))

# LLM — same local LM Studio server the avatar service uses.
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "http://localhost:1234/v1")
LLM_MODEL = os.environ.get("LLM_MODEL", "qwen2.5-3b-instruct")
PIPELINE_LLM_TEMPERATURE = 0.4   # quiz generation wants consistency, not flair
PIPELINE_LLM_MAX_TOKENS = 1800   # summary + a 10-question JSON pool
PIPELINE_LLM_TIMEOUT_S = 600     # CPU generation of ~1.8k tokens is minutes, not seconds

# Quiz pool (CLAUDE.md stage 2: pool of 8–10 MCQs; stage 3 samples 2–3 from it)
QUIZ_POOL_TARGET = 10            # how many MCQs we ask the LLM for
QUIZ_POOL_MIN = 6                # accept the pool if at least this many are valid
QUIZ_MIN_TRANSCRIPT_WORDS = 20   # below this → no speech worth quizzing → quiz-ineligible
QUIZ_TRANSCRIPT_CHAR_CAP = 6000  # cap prompt size; reels are short anyway

# ── Feed ─────────────────────────────────────────────────────────────────────
FEED_PAGE_SIZE = 20

# For You ordering is a transparent recency/popularity score, NOT a
# recommendation algorithm (explicitly out of scope — CLAUDE.md stage 1):
#   score = likes*LIKE_WEIGHT + views*VIEW_WEIGHT - age_days*AGE_PENALTY_PER_DAY
FORYOU_LIKE_WEIGHT = 3.0
FORYOU_VIEW_WEIGHT = 1.0
FORYOU_AGE_PENALTY_PER_DAY = 12.0
