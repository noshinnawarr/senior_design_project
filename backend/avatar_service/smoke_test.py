"""
smoke_test.py – offline loopback check of the real audio stack.
Synthesizes a phrase with tts.py, then transcribes the WAV back with stt.py.
No LM Studio or classifier needed. First run downloads model weights.

Usage: python smoke_test.py
"""

import base64

PHRASE = "Hello! How is your day going so far?"


def main():
    import stt
    import tts

    print(f"TTS: synthesizing {PHRASE!r} ...")
    audio_base64, visemes = tts.synthesize(PHRASE)
    audio_bytes = base64.b64decode(audio_base64)
    print(f"TTS OK: {len(audio_bytes)} bytes of WAV, {len(visemes)} viseme frames")
    assert len(visemes) > 0 and all(0.0 <= v["mouth_open"] <= 1.0 for v in visemes)

    print("STT: transcribing it back ...")
    transcript = stt.transcribe(audio_bytes, suffix=".wav")
    print(f"STT OK: {transcript!r}")
    assert "day" in transcript.lower(), f"unexpected transcript: {transcript!r}"

    print("\nSMOKE TEST PASSED — STT and TTS both work end to end.")


if __name__ == "__main__":
    main()
