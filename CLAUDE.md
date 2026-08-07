# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MindScroll — a final-year BSc capstone (North South University). Classifies how a student scrolls short-form reels (Attentive / Distracted / Impulsive) with a trained ML model, then runs a spoken check-in through a lip-synced 3D avatar backed by a local LLM. Everything runs locally on a CPU-only Windows laptop; there is no cloud dependency by default and conversation transcripts are deliberately never persisted. `SYSTEM_DESIGN.md` is the authoritative architecture document — keep it in sync with structural changes.

**v2 thesis (currently being built):** MindScroll measures attention both passively (scroll behavior) and actively (micro-intervention "probes" — a physical squat break and a video-comprehension quiz), fuses both into an engagement report, and gives the avatar that full picture. The interruptions are the intervention: they exist to break mindless scrolling. Friction is a feature, not a bug.

## Running the system (4 processes)

```powershell
# 1. Classifier service (:5000)
cd backend; python app.py

# 1b. Platform service (:5002) — v2 accounts, uploads, dual feed
cd backend\platform_service; python platform_app.py

# 2. LLM server — LM Studio (:1234), must be up before avatar turns work
lms server start
lms load qwen2.5-3b-instruct.gguf -y
# (lms lives at %USERPROFILE%\.lmstudio\bin\lms.exe if not on PATH)

# 3. Avatar service (:5001) — slow first start: loads Whisper + Coqui models
cd backend\avatar_service; python avatar_app.py

# 4. Frontend (:3000)
cd frontend; npm start      # production build: npm run build
```

Offline audio check (no LLM/classifier needed): `cd backend\avatar_service; python smoke_test.py` — synthesizes a phrase with TTS and transcribes it back with STT. There is no other test suite and no linter beyond CRA's built-in ESLint.

## Architecture

Three independent Flask services plus a React frontend — deliberately **not** one backend:

- **`backend/` — classifier service (:5000, Semester 1, FROZEN).** `app.py` exposes `POST /predict` (scores a session, stores it in `database.db`) and `GET /history`. `model.pkl`/`scaler.pkl` come from the offline training scripts (`train_model.py`, `cluster_model.py`) using `interaction.csv`. **Do not modify this service for v2 features and do not retrain the model on v2 signals** — there is no labeled data for task-based features; fusion happens downstream (see Engagement scoring).

- **`backend/platform_service/` — platform service (:5002, v2 Stages 1–2).** Accounts (opaque bearer tokens in SQLite, `Authorization: Bearer`), video upload (stored under `platform_service/uploads/` on D:, `PLATFORM_UPLOAD_DIR` overridable), For You feed (transparent recency/popularity score in `config.py` — **not** a recommendation algorithm), Following feed (chronological), like/follow toggles, and per-user session history (`POST/GET /api/sessions` — the frontend scores with the frozen classifier's `/predict`, then records the result here keyed to the account). `GET /api/videos/<id>/file` is deliberately unauthenticated (`<video>` tags can't send headers) and serves with `conditional=True` for range/seek support. Stage 2 lives in `media_pipeline.py`: uploads insert with `status='processing'` (both feeds hide those rows) and are queued to a single worker thread — ffmpeg (resolved via `FFMPEG_PATH` → PATH → the `imageio-ffmpeg` bundled binary) extracts mono 16 kHz audio, faster-whisper (multilingual `small` int8, VAD-filtered, weights in `platform_service/models/` on D:) transcribes, and one LM Studio call (`llm.py`, the platform's own client — no cross-service imports) generates a reference summary + ~10 validated MCQs into `quiz_questions`. No/too-little speech (<20 words) → `quiz_eligible=0`, never invented questions. Any failure still ends at `status='ready'` (watchable, just quiz-ineligible), and stuck `processing` rows re-enqueue at boot; the worker starts only in the reloader child (`WERKZEUG_RUN_MAIN`) so uploads aren't processed twice. `GET /api/videos/<id>` exposes status/quiz metadata for Upload.jsx's polling screen.

- **`backend/avatar_service/` — avatar service (:5001, Semester 2).** Reads the classifier **only** via HTTP `GET /history` (`sem1_client.py`) — never import its code or touch `database.db` directly; this isolation is a stated design rule (SYSTEM_DESIGN.md §7). Per-turn pipeline in `pipeline.py`: `stt.py` (faster-whisper, CPU int8) → `llm_client.py` (OpenAI-compatible chat endpoint) → `tts.py` (Coqui VITS + amplitude-envelope viseme extraction). `context_injector.py` builds the system prompt from the classifier report; `session_manager.py` holds in-memory session state. Each of these is a thin swappable wrapper — don't leak STT/TTS/LLM specifics across module boundaries. All tunables live in `config.py`, with `LLM_BASE_URL`/`LLM_MODEL`/`TTS_MODEL_NAME`/`CLASSIFIER_SERVICE_URL` overridable via environment variables.

- **`frontend/`** — CRA React app, plain JS with inline styles on a CSS-variable design system (`src/index.css` — dark theme, `--accent`, label colors, `.card`/`.btn` classes). v2 flow: `Auth.jsx` (`/auth`) → `Feed.jsx` (`/feed`, dual-tab full-viewport scroll-snap feed; same IntersectionObserver watch tracking keyed by video id; End → classifier `/predict` → platform `/api/sessions`) → `Summary.jsx` → `Avatar.jsx` check-in; `Upload.jsx` posts videos. `src/api.js` holds the token-attaching axios client. v1 demo flow still works: `Reels.jsx` (IntersectionObserver watch-time tracking → `POST /predict`) → `Summary.jsx` → `Avatar.jsx` check-in. `Avatar.jsx` records mic audio with MediaRecorder, POSTs it to `/api/session/turn/<id>`, plays returned audio, and writes mouth-openness into a shared `mouthRef` each animation frame — `components/Avatar3D.jsx` (three.js head, ARKit blendshapes, drives `jawOpen`) and `components/AvatarFace2D.jsx` (SVG fallback if the GLB fails) both read that ref so React never re-renders at 60fps. The 3D model is served locally from `public/models/companion.glb` with its KTX2 `basis_transcoder.{js,wasm}` beside it; any GLB exposing `jawOpen`/`eyeBlink_*`/`mouthSmile_*` morphs is a drop-in replacement.

## v2 build plan

Build in this order. Each stage should work end-to-end before starting the next; if the semester runs out, later stages are cut, not earlier ones.

1. **Platform: auth + upload + dual feed. — ✅ DONE (Aug 2026)** Built as `backend/platform_service/` (:5002) + frontend `Auth.jsx`/`Upload.jsx`/`Feed.jsx` (`/auth`, `/feed`, `/upload` routes; `src/api.js` token client; Dashboard shows per-account history when logged in). PWA wrapping still pending (end-of-plan polish step). Original spec: Signup/login (session or JWT — keep it simple), video upload, For You tab (recency/popularity-ordered videos from all users — **no recommendation algorithm; explicitly out of scope**), Following tab (chronological from followed users). Per-user session history keyed to accounts. Mobile-first vertical UI (scroll-snap swipe like TikTok in a phone browser). This stays a **web app** — do not build native mobile; the stack is local Python and every needed capability (camera, mic, IntersectionObserver) exists in mobile browsers. PWA wrapping (manifest + service worker) is a polish step at the end.

2. **Upload-time AI pipeline. — ✅ DONE (Aug 2026)** Built as `platform_service/media_pipeline.py` + `llm.py` (see the platform service bullet above for the full mechanics). Original spec: All heavy AI work happens at upload time, never at scroll time (CPU laptop cannot do it live). On upload: ffmpeg extracts audio → faster-whisper transcribes → local LLM generates a **pool of 8–10 MCQs** plus a reference summary → all stored with the video. Videos with no speech are marked **quiz-ineligible** (do not generate questions from nothing; keyframe captioning is documented future work only).

3. **Cognitive probe (quiz interstitial). — ✅ DONE (Aug 2026)** Built as `platform_service/probe_grading.py` + `frontend/src/components/ProbeInterstitial.jsx`, triggered from `Feed.jsx` (chance 0.35 after a ≥3 s watch of a quiz-eligible video, once per video per session; `localStorage.ms_probe_chance` overrides for demos — set to `"1"` to probe every eligible video). MCQ answers grade server-side against the pool (`GET /api/videos/<id>/quiz` sends no answers); free-text grades via one LLM rubric call vs the stored summary — the prompt uses two contrasting few-shot examples because qwen-3b parrots literal placeholder scores. Probes (including skips, accuracy NULL) land in the `probes` table with latency + hesitation ms; `GET /api/probes` serves them for stage-5 fusion. Original spec: Randomly after a video: full-screen interstitial with either 2–3 questions **randomly sampled from the pool** (shuffle MCQ options) or a "describe this video" free-text prompt graded by the local LLM against the stored reference summary (0–1 rubric score, single LLM call). Skippable. Record per-probe: completed/skipped, accuracy, response latency, hesitation time.

4. **Movement probe (squat interstitial).** Full-screen interstitial: "Do N squats to continue (or skip)", N random in 5–10. **One exercise only — squats; no random exercise types.** Pose detection runs **entirely in the browser** with MediaPipe Pose Landmarker (JS/tasks-vision build): knee-angle state machine (standing >160° → deep <100° → standing = 1 rep). Camera frames never leave the device. A consent screen precedes first camera use, stating landmarks are processed in-browser and never uploaded. Record: completed/skipped, time-to-complete, hesitation.

5. **Engagement scoring (fusion module).** New module in the avatar service (or a small standalone module — not in the frozen classifier). Fuses via a **transparent weighted rubric** (rule-based, explainable — not a retrained model): (a) classifier label from `GET /history`, (b) task compliance rate, (c) quiz accuracy, (d) response latency, (e) skip patterns. Skips are a signal, not an error. Output: the session engagement report.

6. **Avatar context upgrade.** `context_injector.py` receives the fused report (e.g. "completed 2 of 4 squat breaks, 40% comprehension accuracy, skipped both free-text prompts") so check-ins reference actual behavior. Keep the injected report short — CPU prompt-processing time scales with context length.

7. **Latency work + optional cloud mode.** In both modes: LLM sentence-streaming (stream tokens from LM Studio, cut at first sentence boundary, TTS per sentence, frontend plays from an audio-chunk queue), `max_tokens` ≈ 60–80 with brevity in the system prompt, whisper tiny/base int8 + VAD, mono 16 kHz recording, pre-synthesized fixed phrases (greeting/crisis/fallback), warm-up calls at service boot. Then, behind `config.py` flags as alternative backends in the existing wrappers: **Privacy mode** (default, fully local) vs **Low-latency mode** (cloud STT/TTS, optionally cloud LLM). Never remove the local path. Consider Piper TTS as a faster local swap inside `tts.py`.

   **Do not pursue:** fine-tuning Moshi or other speech models on Colab/Kaggle — it doesn't reduce latency and can't be deployed on this hardware. Moshi remains the documented GPU future-work path (SYSTEM_DESIGN §9); the swappable `llm_client.py`/`pipeline.py` boundary must stay migration-ready.

8. **Evaluation instrumentation.** Per-stage timing logs on avatar turns (STT ms / LLM ms / TTS ms / total) for a Privacy-vs-Low-latency latency table, and per-video attention metrics before vs after probes (research question for the report: does attention improve immediately after an interruption?).

## Safety design (do not weaken)

The avatar's guardrails are architectural, not prompt-only: `session_manager.check_crisis_language()` runs a **deterministic** keyword scan on every transcript *before* the LLM sees it — on a match the LLM is bypassed entirely, a fixed crisis message (`config.CRISIS_RESPONSE_MESSAGE`) is returned, and the session ends. This ordering holds **regardless of STT backend** (local or cloud). Sessions hard-cap at 300 s / 14 turns. The system prompt forbids diagnosis/clinical claims. Any change to the turn flow — including sentence-streaming — must preserve the scan-before-LLM ordering.

Privacy additions for v2: pose landmarks are computed in-browser and never uploaded; conversation transcripts remain non-persisted; video transcripts/quizzes are content metadata and may be stored; camera use requires an explicit consent screen.

## Environment gotchas

- Python 3.13 works for the whole avatar stack, but `coqui-tts` requires `transformers<5`, and the VITS model needs the **espeak-ng system package** (`winget install eSpeak-NG.eSpeak-NG`; `tts.py` patches PATH for the default install dir).
- `stt.py` uses `delete=False` temp files + manual unlink because on Windows faster-whisper can't reopen a still-open NamedTemporaryFile — keep that pattern.
- If the LLM server is down, `llm_client.py` silently returns a fallback reply ("having trouble connecting") rather than erroring — check LM Studio first when the avatar sounds canned.
- The user's C: drive is nearly full — install anything large (tools, model weights, ffmpeg, uploaded videos) to D:. Uploaded video storage should live on D: from day one.
- There is no system ffmpeg on this machine; the pipeline falls back to the static binary bundled with the `imageio-ffmpeg` pip package (installed Aug 2026). A real ffmpeg on PATH or `FFMPEG_PATH` takes precedence if one ever appears.
