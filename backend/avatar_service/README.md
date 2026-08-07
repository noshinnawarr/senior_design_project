# MindScroll Avatar Service (Semester 2)

Speech-in / speech-out conversational avatar backend. Reads the Semester 1
classifier's latest session over HTTP and runs a warm, supportive spoken
check-in through the frontend's lip-synced avatar. See `../../SYSTEM_DESIGN.md`
for the full architecture.

## Setup

```bash
pip install -r requirements.txt
```

You also need a local LLM server. The default is **LM Studio**:

1. Install LM Studio (lmstudio.ai) and download `Qwen2.5-3B-Instruct` (Q4_K_M).
2. Start the local server (default `http://localhost:1234`) from the
   Developer tab with the model loaded.
3. Done — `config.py` targets LM Studio out of the box. To use **Ollama**
   instead, set `LLM_BASE_URL=http://localhost:11434/v1` and
   `LLM_MODEL=qwen2.5:3b-instruct` as environment variables.

First run downloads the Whisper (`small.en`, int8) and Coqui VITS weights
automatically — allow a few minutes and internet access once.

## Run (full demo = 4 processes)

```
Terminal 1: cd backend && python app.py                  # classifier, :5000
Terminal 2: cd backend/avatar_service && python avatar_app.py   # avatar, :5001
LM Studio:  local server running                          # LLM, :1234
Terminal 3: cd frontend && npm start                      # React app, :3000
```

The avatar service works even if the classifier is down or has no history —
it falls back to a general check-in without a pattern-specific strategy.

## API

| Endpoint | Method | Body | Returns |
|---|---|---|---|
| `/api/health` | GET | – | `{status}` |
| `/api/session/start` | POST | `{}` or `{"report": {...}}` | `session_id`, greeting `text`, `audio_base64`, `visemes` |
| `/api/session/turn/<id>` | POST | multipart `audio` file | `user_text`, reply `text`, `audio_base64`, `visemes`, `session_status` |
| `/api/session/end/<id>` | POST | – | `session_id`, `session_status` |

`session_status` is one of `active`, `ended_time_limit`, `ended_crisis_redirect`,
`ended_explicit`.

`visemes` is a list of `{time_ms, mouth_open}` samples (50ms frames,
mouth_open ∈ [0,1]) derived from the amplitude envelope — the frontend drives
the avatar's mouth from it during playback.

## Safety design

- The system prompt (`context_injector.py`) forbids diagnosis and clinical
  claims, and scripts the three conversation phases (check-in → one strategy
  → supportive close).
- `session_manager.check_crisis_language()` runs a **deterministic** keyword
  scan on every transcript *before* the LLM sees it. On a match the LLM is
  bypassed entirely, a fixed crisis-support message is returned, and the
  session ends. This never depends on model judgment.
- Sessions are hard-capped at 300 seconds / 14 turns, with a one-time
  wrap-up nudge injected as the cap approaches.

## File map

| File | Responsibility |
|---|---|
| `avatar_app.py` | Flask API / entry point |
| `config.py` | Ports, model choices, session limits, crisis keywords |
| `sem1_client.py` | Reads classifier `/history` over HTTP (never touches its DB) |
| `context_injector.py` | Report → system prompt (roles + ethical hard rules) |
| `session_manager.py` | In-memory state, caps, crisis safety net |
| `pipeline.py` | One turn: STT → LLM → TTS → visemes |
| `stt.py` | faster-whisper wrapper (CPU, int8) |
| `llm_client.py` | OpenAI-compatible LLM client (LM Studio by default) |
| `tts.py` | Coqui TTS + amplitude-envelope viseme extraction |

GPU/Moshi migration path: see SYSTEM_DESIGN.md §9 — only `llm_client.py`
and the `pipeline.py` chain change; everything else is backend-agnostic.
