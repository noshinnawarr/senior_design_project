"""
tts.py – Coqui TTS synthesis + amplitude-envelope viseme extraction.
Lip-sync is mouth-openness from the amplitude envelope, not true
phoneme-to-viseme mapping — visually convincing, not linguistically precise
(SYSTEM_DESIGN.md §10). Swap point for a real phoneme-to-viseme mapper.
GPU-MIGRATION: removed once Moshi handles audio-out natively (see §9).
"""

import base64
import io
import os
import shutil

# The VITS model phonemizes with espeak-ng. On Windows the default install
# location often isn't on PATH yet — add it before TTS probes for the binary.
if os.name == "nt" and shutil.which("espeak-ng") is None:
    _espeak_dir = r"C:\Program Files\eSpeak NG"
    if os.path.isdir(_espeak_dir):
        os.environ["PATH"] = _espeak_dir + os.pathsep + os.environ["PATH"]

import numpy as np
import soundfile as sf
from TTS.api import TTS

from config import TTS_MODEL_NAME, TTS_SAMPLE_RATE

_tts = None

VISEME_FRAME_MS = 50  # one mouth-openness sample every 50ms
VISEME_GAIN = 6.0  # heuristic RMS -> mouth-openness gain, clipped to [0, 1]


def _get_tts():
    global _tts
    if _tts is None:
        _tts = TTS(model_name=TTS_MODEL_NAME, progress_bar=False, gpu=False)
    return _tts


def synthesize(text):
    """Returns (audio_base64, visemes) where visemes is a list of
    {time_ms, mouth_open} samples derived from the waveform's amplitude
    envelope."""
    engine = _get_tts()
    wav = np.array(engine.tts(text=text), dtype=np.float32)
    sample_rate = engine.synthesizer.output_sample_rate or TTS_SAMPLE_RATE

    return _wav_to_base64(wav, sample_rate), _extract_visemes(wav, sample_rate)


def _wav_to_base64(wav, sample_rate):
    buffer = io.BytesIO()
    sf.write(buffer, wav, sample_rate, format="WAV")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _extract_visemes(wav, sample_rate):
    frame_samples = int(sample_rate * VISEME_FRAME_MS / 1000)
    if frame_samples <= 0:
        return []

    visemes = []
    for start in range(0, len(wav), frame_samples):
        frame = wav[start:start + frame_samples]
        if len(frame) == 0:
            continue
        rms = float(np.sqrt(np.mean(frame ** 2)))
        mouth_open = min(1.0, rms * VISEME_GAIN)
        visemes.append({
            "time_ms": int(start / sample_rate * 1000),
            "mouth_open": round(mouth_open, 3),
        })
    return visemes
