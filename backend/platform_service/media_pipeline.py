"""
media_pipeline.py – upload-time AI pipeline (v2 Stage 2).

On every upload: ffmpeg extracts the audio track → faster-whisper transcribes
it → the local LLM writes a reference summary plus a pool of MCQs → everything
is stored on the video row / quiz_questions table. Videos with no usable
speech are marked quiz-ineligible (we never generate questions from nothing;
keyframe captioning is documented future work only).

All of this runs on a single background worker thread so a CPU-bound Whisper
or LLM call never blocks the Flask request thread, and so two uploads can't
run Whisper concurrently on this CPU-only laptop. The feed hides videos while
`status = 'processing'`; whatever happens, a processed video always ends at
`status = 'ready'` — a pipeline failure degrades to "watchable, no quiz",
never to an invisible video.
"""

import json
import logging
import os
import queue
import subprocess
import tempfile
import threading

import config
import llm
from db import get_db

log = logging.getLogger("platform.pipeline")

_queue = queue.Queue()
_started = False

_whisper_model = None


def start_worker():
    """Start the single worker thread and re-enqueue any videos left stuck in
    'processing' by a previous run. Call once at service boot."""
    global _started
    if _started:
        return
    _started = True
    with get_db() as conn:
        stuck = conn.execute("SELECT id FROM videos WHERE status = 'processing'").fetchall()
    for row in stuck:
        log.info("re-enqueueing video %s left in 'processing'", row["id"])
        _queue.put(row["id"])
    threading.Thread(target=_worker_loop, daemon=True, name="media-pipeline").start()


def enqueue(video_id):
    _queue.put(video_id)


def _worker_loop():
    while True:
        video_id = _queue.get()
        try:
            _process(video_id)
        except Exception:
            log.exception("pipeline failed for video %s", video_id)
        finally:
            # Never leave a video invisible: whatever happened above, it is
            # now watchable; quiz eligibility defaults to no.
            with get_db() as conn:
                conn.execute(
                    """UPDATE videos SET status = 'ready',
                       quiz_eligible = COALESCE(quiz_eligible, 0)
                       WHERE id = ?""",
                    (video_id,),
                )


def _process(video_id):
    with get_db() as conn:
        row = conn.execute("SELECT filename FROM videos WHERE id = ?", (video_id,)).fetchone()
    if row is None:
        return
    video_path = os.path.join(config.UPLOAD_DIR, row["filename"])
    if not os.path.isfile(video_path):
        log.warning("video %s file missing on disk", video_id)
        return

    transcript = _extract_transcript(video_id, video_path)
    with get_db() as conn:
        conn.execute("UPDATE videos SET transcript = ? WHERE id = ?", (transcript, video_id))

    if len(transcript.split()) < config.QUIZ_MIN_TRANSCRIPT_WORDS:
        log.info("video %s: no usable speech (%d words) — quiz-ineligible",
                 video_id, len(transcript.split()))
        with get_db() as conn:
            conn.execute("UPDATE videos SET quiz_eligible = 0 WHERE id = ?", (video_id,))
        return

    summary, questions = _generate_quiz(transcript)
    with get_db() as conn:
        if summary:
            conn.execute("UPDATE videos SET summary = ? WHERE id = ?", (summary, video_id))
        if questions:
            conn.execute("DELETE FROM quiz_questions WHERE video_id = ?", (video_id,))
            conn.executemany(
                """INSERT INTO quiz_questions (video_id, question, options, correct_index)
                   VALUES (?, ?, ?, ?)""",
                [(video_id, q["question"], json.dumps(q["options"]), q["correct_index"])
                 for q in questions],
            )
        # Eligible only with both artifacts: stage 3's free-text probe needs the
        # reference summary and its MCQ probe needs the pool.
        eligible = 1 if (summary and questions) else 0
        conn.execute("UPDATE videos SET quiz_eligible = ? WHERE id = ?", (eligible, video_id))
    log.info("video %s: quiz_eligible=%s (%d questions)", video_id, eligible, len(questions))


# ── audio → transcript ───────────────────────────────────────────────────────

def _extract_transcript(video_id, video_path):
    """ffmpeg → mono 16 kHz wav → faster-whisper. Returns '' when the video
    has no audio track or no recognizable speech."""
    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tmp.close()  # Windows: ffmpeg can't write to a file we still hold open
    try:
        proc = subprocess.run(
            [config.FFMPEG_PATH, "-y", "-i", video_path,
             "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", tmp.name],
            capture_output=True, timeout=300,
        )
        if proc.returncode != 0 or os.path.getsize(tmp.name) < 1024:
            log.info("video %s: no audio track extracted", video_id)
            return ""
        model = _get_whisper()
        # vad_filter skips music/silence so Whisper doesn't hallucinate lyrics
        segments, _info = model.transcribe(tmp.name, beam_size=1, vad_filter=True)
        return " ".join(seg.text.strip() for seg in segments).strip()
    finally:
        os.unlink(tmp.name)


def _get_whisper():
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel  # deferred: heavy import
        _whisper_model = WhisperModel(
            config.PIPELINE_STT_MODEL_SIZE,
            device=config.PIPELINE_STT_DEVICE,
            compute_type=config.PIPELINE_STT_COMPUTE_TYPE,
            download_root=config.WHISPER_CACHE_DIR,  # keep weights on D:
        )
    return _whisper_model


# ── transcript → summary + MCQ pool ──────────────────────────────────────────

_QUIZ_PROMPT = """You write comprehension quizzes about short videos, from their transcripts.

TRANSCRIPT:
\"\"\"{transcript}\"\"\"

Write:
1. A 2-3 sentence factual summary of what the video says.
2. {n} multiple-choice questions testing whether someone actually paid attention. Each question must be answerable from the transcript alone, have exactly 4 options, and exactly one correct option. Vary difficulty. Do not reference "the transcript" — say "the video".

Reply with ONLY this JSON, no other text:
{{"summary": "...", "questions": [{{"question": "...", "options": ["...", "...", "...", "..."], "correct_index": 0}}]}}"""


def _generate_quiz(transcript):
    """One LLM call → (summary, [validated question dicts]). Either may come
    back empty if the LLM is down or its output is unusable; one retry."""
    prompt = _QUIZ_PROMPT.format(
        transcript=transcript[:config.QUIZ_TRANSCRIPT_CHAR_CAP],
        n=config.QUIZ_POOL_TARGET,
    )
    for attempt in (1, 2):
        reply = llm.get_completion([{"role": "user", "content": prompt}])
        data = llm.extract_json(reply)
        if data is None:
            log.warning("quiz generation attempt %d: no parseable JSON", attempt)
            continue
        summary = (data.get("summary") or "").strip()
        questions = [q for q in data.get("questions", []) if _valid_question(q)]
        if summary and len(questions) >= config.QUIZ_POOL_MIN:
            return summary, questions[:config.QUIZ_POOL_TARGET]
        log.warning("quiz generation attempt %d: summary=%s, %d valid questions",
                    attempt, bool(summary), len(questions))
    return "", []


def _valid_question(q):
    return (
        isinstance(q, dict)
        and isinstance(q.get("question"), str) and q["question"].strip()
        and isinstance(q.get("options"), list) and len(q["options"]) == 4
        and all(isinstance(o, str) and o.strip() for o in q["options"])
        and isinstance(q.get("correct_index"), int) and 0 <= q["correct_index"] <= 3
    )
