"""
stt.py – faster-whisper wrapper, CPU int8 (SYSTEM_DESIGN.md §4.2, §7).
GPU-MIGRATION: removed once Moshi handles audio-in natively (see §9).
"""

import os
import tempfile

from faster_whisper import WhisperModel

from config import STT_COMPUTE_TYPE, STT_DEVICE, STT_MODEL_SIZE

_model = None


def _get_model():
    global _model
    if _model is None:
        _model = WhisperModel(STT_MODEL_SIZE, device=STT_DEVICE, compute_type=STT_COMPUTE_TYPE)
    return _model


def transcribe(audio_bytes, suffix=".wav"):
    """audio_bytes: raw bytes of an uploaded audio file (wav, webm, ogg, …).
    suffix: the original file extension, used as a decoding hint.
    Returns the transcript as a single string.

    Uses delete=False + a manual finally-unlink instead of the usual
    with-block: on Windows, faster-whisper can't reopen a NamedTemporaryFile
    that this process still holds open for writing.
    """
    model = _get_model()

    tmp = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    try:
        tmp.write(audio_bytes)
        tmp.close()
        segments, _info = model.transcribe(tmp.name, beam_size=1)
        return " ".join(segment.text.strip() for segment in segments).strip()
    finally:
        os.unlink(tmp.name)
