# MindScroll — System Design Document

**Project:** MindScroll (Semester 1 classifier + Semester 2 conversational avatar)
**Type:** Final-year BSc CSE capstone, North South University
**Prepared for:** Project documentation / presentation

---

## 1. Overview

MindScroll is a two-stage behavioral-awareness system for university
students. It observes how someone scrolls through short-form video reels,
classifies the interaction pattern as **Attentive**, **Distracted**, or
**Impulsive**, and then has a warm, spoken conversation with the user
through a 3D avatar — checking in on their day, offering one evidence-based
organizational strategy suited to that pattern, and closing supportively.
It is a **behavioral-awareness tool, not a diagnostic one**: it never
claims to detect ADHD or any clinical condition, and always defers serious
concerns to real professional help.

The system is built as **one unified project** with three cooperating
backend services, not separate codebases:

1. **Classifier service** (Semester 1, frozen) — trained ML model that
   scores a scrolling session and stores history.
2. **Avatar service** (Semester 2) — reads that score, builds a
   conversation context, and runs a full speech-in / speech-out dialogue
   loop with the user through a lip-synced 3D avatar.
3. **Platform service** (v2) — accounts, video upload, and the dual
   For You / Following feed; keys session history to user accounts.

---

## 2. Goals and non-goals

**Goals**
- Turn a passive behavioral score into a natural, spoken, supportive
  conversation.
- Run entirely on a CPU-only laptop during development, with a clear,
  isolated upgrade path to a GPU-based full-duplex model (Moshi) later.
- Bake ethical guardrails into the architecture itself (prompt design +
  a deterministic safety net), not just into hopeful prompt wording.
- Ship a demo-ready, visually convincing 3D avatar with live lip-sync.

**Non-goals**
- Not a medical or diagnostic system; makes no clinical claims.
- Not designed for multi-user concurrent production load — in-memory
  session state is sufficient for a single-user capstone demo.
- Not persisting avatar conversation transcripts long-term (session ends,
  state is discarded) — only the classifier's `database.db` persists
  historical attention data.

---

## 3. High-level architecture

```
                          ┌─────────────────────────┐
                          │      React frontend       │
                          │  mic capture · 3D avatar   │
                          │  · playback · lip-sync UI   │
                          └──────────┬─────────────────┘
                                     │  HTTP (JSON + multipart audio)
                 ┌───────────────────┴────────────────────┐
                 │                                          │
                 ▼                                          ▼
   ┌───────────────────────────┐             ┌───────────────────────────────┐
   │  Classifier service :5000  │             │   Avatar service :5001         │
   │  (existing app.py)          │◄───────────┤   (new avatar_app.py)          │
   │                              │  GET        │                                 │
   │  /predict  -> label+conf     │  /history   │  /api/session/start            │
   │  /history  -> past sessions  │             │  /api/session/turn/<id>        │
   │                              │             │  /api/session/end/<id>         │
   │  model.pkl, scaler.pkl        │             │                                 │
   │  database.db (sqlite)         │             │  context_injector.py           │
   └───────────────────────────┘             │  session_manager.py             │
                                                │  pipeline.py                     │
                                                └───────┬───────────────┬─────────┘
                                                          │               │
                                       ┌──────────────────┘               └──────────────┐
                                       ▼                                                  ▼
                          ┌─────────────────────────┐                    ┌─────────────────────────┐
                          │  faster-whisper (STT)     │                    │  LM Studio :1234           │
                          │  runs in-process, CPU      │                    │  Qwen2.5-3B-Instruct-Q4     │
                          └─────────────────────────┘                    └─────────────────────────┘
                                       │
                                       ▼
                          ┌─────────────────────────┐
                          │  Coqui TTS + viseme        │
                          │  extraction, CPU            │
                          └─────────────────────────┘
```

*(Not shown above: the v2 **platform service on :5002** sits beside the
classifier and avatar services and is called directly by the frontend
for auth, uploads, feeds, and per-user session history. It never talks
to the other two services.)*

**Why separate backend services instead of one:** the classifier is a
completed, working Semester 1 deliverable — it should not be modified or
put at risk. The avatar backend is additive and reads from it over a
plain HTTP call (`GET /history`), and the v2 platform service is likewise
additive, so each can be developed, tested, and demoed independently,
and any of them can be restarted without breaking the others.

---

## 4. Component breakdown

### 4.1 Classifier service (existing, port 5000)
| Piece | Responsibility |
|---|---|
| `train_model.py` / `cluster_model.py` | Offline training scripts; produce `model.pkl` (+ `scaler.pkl` for the clustering approach) from `interaction.csv` |
| `app.py` | Flask API: `POST /predict` scores a session and stores it in `database.db`; `GET /history` returns past sessions |
| `database.db` | SQLite store of every scored session (date, label, confidence, watch_ratio, engagement flags) |

### 4.2 Avatar service (new, port 5001)
| File | Responsibility |
|---|---|
| `avatar_app.py` | Flask API exposing session start/turn/end endpoints; the entry point |
| `config.py` | Central configuration — ports, model choices, session limits, crisis keywords. Marked swap-points for the future GPU migration |
| `sem1_client.py` | Reads the latest session from the classifier's `/history` endpoint over HTTP; builds the report dict |
| `context_injector.py` | Turns the report into the LLM system prompt; encodes the three conversational roles and all ethical hard rules |
| `session_manager.py` | In-memory conversation state; enforces the 4–5 min / 14-turn cap; runs the deterministic crisis-keyword safety net |
| `pipeline.py` | Orchestrates one turn: STT → LLM → TTS → viseme extraction |
| `stt.py` | faster-whisper wrapper (CPU, int8) |
| `llm_client.py` | Thin HTTP client for the local LLM server's OpenAI-compatible endpoint (Ollama by default) |
| `tts.py` | Coqui TTS synthesis + amplitude-envelope viseme extraction for lip-sync |

### 4.2b Platform service (v2, port 5002)
| File | Responsibility |
|---|---|
| `platform_app.py` | Flask API: auth, video upload, feeds, likes/follows, per-user session history |
| `config.py` | Port, upload dir (on D:, `PLATFORM_UPLOAD_DIR` overridable), max upload size, transparent For You score weights, Stage-2 pipeline tunables (ffmpeg path, Whisper model, quiz pool sizes, LLM settings) |
| `db.py` | SQLite schema (`platform.db`): users, tokens, videos, follows, likes, sessions, quiz_questions. Video rows carry the Stage-2 columns (`status`, `transcript`, `summary`, `quiz_eligible`) filled by the pipeline |
| `auth.py` | Password hashing (werkzeug) + opaque bearer tokens; `login_required` decorator |
| `media_pipeline.py` | Upload-time AI pipeline (Stage 2): a single background worker thread runs ffmpeg audio extraction → faster-whisper transcription → local-LLM summary + MCQ-pool generation, then stamps the video `ready` |
| `llm.py` | Thin client for the local LLM server — the platform's own copy; services never import each other's code (§7) |

Design notes: the For You ordering is a single transparent SQL score
(likes/views weighted minus an age penalty) — deliberately **not** a
recommendation algorithm, which is out of scope. The frozen classifier
still does all scoring; the frontend POSTs its `/predict` result to
`POST /api/sessions` so history is keyed to the account. Video files are
served unauthenticated (HTML `<video>` tags cannot send Authorization
headers) with unguessable UUID filenames, and with HTTP Range support
so the player can seek.

**Upload-time AI pipeline (Stage 2).** All heavy AI work happens once, at
upload — never at scroll time (the CPU laptop cannot do it live). Uploads
are inserted with `status = 'processing'` (both feeds hide such videos) and
queued to one background worker thread, so two uploads never run Whisper or
the LLM concurrently on this CPU. Per video: ffmpeg extracts mono 16 kHz
audio → faster-whisper (multilingual `small`, int8, VAD-filtered) transcribes
→ one LLM call produces a 2–3-sentence reference summary plus a pool of ~10
MCQs (validated: 4 options each, one correct; accepted at ≥6), stored in
`quiz_questions`. Stage 3 samples 2–3 per probe from that pool and grades
free-text answers against the stored summary. Videos with no audio track or
under ~20 transcribed words are marked `quiz_eligible = 0` — questions are
never generated from nothing (keyframe captioning is documented future work).
Failure degrades, never blocks: an unreachable LLM or a bad transcript ends
at `status = 'ready'` with `quiz_eligible = 0`, so a video can always be
watched; videos stuck in `processing` are re-queued at service boot. ffmpeg
resolves via `FFMPEG_PATH` → system PATH → the static binary bundled with
the `imageio-ffmpeg` package; Whisper weights download to a `models/` dir
beside the service on D: (the C: drive is nearly full).

### 4.3 External local services
| Service | Role |
|---|---|
| LM Studio | Hosts the quantized LLM (Qwen2.5-3B-Instruct-Q4_K_M) behind a local OpenAI-compatible REST API on :1234. Used by the avatar service per turn and by the platform service at upload time. Ollama (:11434) is a drop-in alternative via the `LLM_BASE_URL` / `LLM_MODEL` env vars |
| faster-whisper | In-process CPU speech-to-text, no external server. Two instances: `small.en` in the avatar service (per-turn latency), multilingual `small` in the platform pipeline (upload-time quality) |
| Coqui TTS | In-process CPU text-to-speech |

### 4.4 Frontend (built — React, port 3000)
| Piece | Responsibility |
|---|---|
| `pages/Home.jsx` | Landing page — explains the watch → understand → talk-it-through flow |
| `pages/Reels.jsx` | Reels player; IntersectionObserver watch-time tracking + per-video engagement, POSTs to `/predict` |
| `pages/Summary.jsx` | Session result — label, watch-ratio meter, signal breakdown, entry to the check-in |
| `pages/Dashboard.jsx` | History, per-label stats, and a recent-trend strip from `/history` |
| `pages/Avatar.jsx` | Check-in page — `MediaRecorder` mic capture POSTed to `/api/session/turn/<id>`, audio playback synced to the viseme timeline, live transcript |
| `components/Avatar3D.jsx` | Three.js head with 52 ARKit blendshapes (`jawOpen`, `eyeBlink_*`, …), morph targets driven by the `visemes` array each turn. Served locally from `public/models/companion.glb` — no runtime network dependency. (The Ready Player Me CDN originally planned here no longer resolves; any GLB exposing the same morphs is a drop-in replacement.) |
| `components/AvatarFace2D.jsx` | SVG fallback face on the same viseme contract, used automatically if the GLB fails to load |

---

## 5. Data flow (sequence)

**Session start**
1. Frontend calls `POST /api/session/start` on the avatar service (port 5001), optionally passing a `report`.
2. If no report is passed, `sem1_client.py` calls `GET /history` on the classifier service (port 5000) and takes the most recent session.
3. `context_injector.py` builds the system prompt (attention label, confidence, watch-ratio, engagement, 7-session trend + ethical hard rules + the three-role script).
4. `session_manager.py` creates an in-memory session and stores the system prompt as the first message.
5. `pipeline.py` sends the message list to the local LLM server, gets the avatar's opening greeting.
6. `tts.py` synthesizes the greeting to WAV and extracts a viseme timeline.
7. Response returns `session_id`, `text`, `audio_base64`, `visemes` to the frontend.

**Each conversation turn**
1. Frontend records user speech, POSTs it as multipart audio to `/api/session/turn/<session_id>`.
2. `stt.py` transcribes it with faster-whisper.
3. `session_manager.check_crisis_language()` scans the transcript **before** anything else happens.
   - If matched: the LLM is bypassed entirely, a fixed crisis-support message is returned, and the session ends. This is deterministic by design — it must never depend on model judgment.
   - If not matched: the turn proceeds normally.
4. If the session is nearing the time cap, a one-time wrap-up nudge is injected into the message history.
5. `llm_client.py` sends the full conversation to the local LLM server and gets a reply.
6. `tts.py` synthesizes the reply and extracts visemes.
7. Response includes `user_text` (for captions/debugging), the reply text, audio, visemes, and a `session_status` flag (`active`, `ended_time_limit`, or `ended_crisis_redirect`).

---

## 6. API contract summary

**Classifier service (existing, :5000)**
- `POST /predict` — body: engagement/watch_ratio features → returns `{label, confidence}`
- `GET /history` — returns array of past sessions, most recent first

**Avatar service (new, :5001)**
- `POST /api/session/start` — body: `{}` or `{"report": {...}}` → returns opening greeting + audio + visemes
- `POST /api/session/turn/<session_id>` — multipart `audio` file → returns reply + audio + visemes + status
- `POST /api/session/end/<session_id>` — explicit termination
- `GET /api/health` — liveness check

**Platform service (v2, :5002)** — all endpoints except signup/login and
video files require `Authorization: Bearer <token>`
- `POST /api/auth/signup` · `POST /api/auth/login` → `{token, user}`; `POST /api/auth/logout`; `GET /api/auth/me`
- `POST /api/videos` — multipart `file` + `caption` → video row (`status: processing`; the Stage-2 pipeline runs in the background)
- `GET /api/videos/<id>` — single video + pipeline status/quiz metadata (polled by the upload page)
- `GET /api/videos/<id>/file` — the video bytes (unauthenticated, Range-capable)
- `POST /api/videos/<id>/like` · `POST /api/videos/<id>/view`
- `POST /api/users/<id>/follow` — toggle
- `GET /api/feed/foryou` · `GET /api/feed/following` — paged with `offset`
- `POST /api/sessions` — record a classifier result for this account; `GET /api/sessions` — the account's history
- `GET /api/health` — liveness check

---

## 7. Non-functional requirements

| Concern | Design decision |
|---|---|
| **No GPU on dev machine** | Whisper runs int8-quantized on CPU; TTS uses the lightweight `vits` model, not XTTS-v2; LLM is a Q4-quantized ≤3B model served locally by LM Studio |
| **Session length budget** | Hard cap at 300s and 14 turns (`config.py`), independent of Moshi's context window, so the cap is meaningful even before the GPU migration |
| **Latency** | Expected per-turn latency ≈4–11s on a typical laptop CPU (Whisper ~1–3s, LLM ~2–6s, TTS ~1–2s) — acceptable for a turn-based demo, not full-duplex yet |
| **Ethical safety** | Two layers: (1) system-prompt hard rules against diagnosis/clinical language, (2) a deterministic keyword safety net in `session_manager.py` that bypasses the LLM entirely for crisis language |
| **Isolation from Sem1** | Avatar service only ever reads from the classifier via HTTP `GET /history` — never writes to its database, never imports its code, runs as a fully separate process on a separate port |
| **Extensibility** | Every LLM/STT/TTS module is a thin, swappable wrapper behind a stable function signature, so the Moshi GPU migration only touches `llm_client.py` (and removes the separate STT/TTS calls) |

---

## 8. Deployment view (current, single-machine demo)

```
Laptop (CPU only)
├── Terminal 1: python app.py           (classifier, :5000)
├── Terminal 2: python platform_app.py  (platform, :5002 — v2 accounts/upload/feed)
├── Terminal 3: python avatar_app.py    (avatar backend, :5001)
├── LM Studio app running in background  (local LLM server, :1234)
└── Terminal 4: npm start               (React frontend, :3000)
```

All four processes run locally on the same machine for the demo. No
external network dependency at demo time: the 3D avatar model is bundled
in `frontend/public/models/`, and the Whisper/Coqui/LM Studio weights are
one-time downloads cached before the demo.

---

## 9. Future migration path (GPU / Moshi)

The architecture was deliberately built so this swap touches the fewest
possible files:

1. Replace `llm_client.py`'s target with Moshi's full-duplex GPU endpoint.
2. Remove the separate `stt.py` → LLM → `tts.py` chain in `pipeline.py`,
   since Moshi handles audio-in/audio-out natively in one pass.
3. `context_injector.py`, `session_manager.py`, `sem1_client.py`, and the
   classifier service require **no changes** — the report schema and
   safety net are backend-agnostic.
4. Session duration caps in `config.py` were already set with Moshi's
   context window in mind (4–5 minutes), so no re-tuning needed.

---

## 10. Known limitations (worth stating explicitly in the writeup)

- The crisis-keyword safety net is a coarse first line of defense, not a
  substitute for a dedicated crisis-detection classifier — flagged
  honestly as future work.
- Lip-sync uses amplitude-envelope mouth-openness, not true
  phoneme-to-viseme mapping — visually convincing but not linguistically
  precise (extension point documented in `tts.py`).
- Session state is in-memory only; a backend restart loses any
  in-progress conversation (acceptable for a single-user demo, not for
  production multi-user use).
