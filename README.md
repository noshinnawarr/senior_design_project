# MindScroll

**A two-stage behavioral-awareness system for university students.**
Final-year BSc CSE capstone, North South University.

MindScroll watches how you scroll through short-form video reels, classifies
the interaction pattern as **Attentive**, **Distracted**, or **Impulsive**,
and then checks in with you through a warm, spoken conversation with a
lip-synced avatar — offering one evidence-based organizational strategy
suited to your pattern.

It is a **behavioral-awareness tool, not a diagnostic one**: it never claims
to detect ADHD or any clinical condition, and always defers serious concerns
to real professional help.

Full architecture: [`SYSTEM_DESIGN.md`](SYSTEM_DESIGN.md).

## How it works

1. **Watch** — the React frontend plays short-form reels and records your
   interaction signals (watch ratio, likes, comments, shares, …).
2. **Classify** — the Semester 1 classifier service scores the session and
   stores it in its history.
3. **Talk** — the Semester 2 avatar service reads that history, builds a
   conversation context, and runs a full speech-in / speech-out check-in:
   your mic audio → Whisper (STT) → local LLM → Coqui (TTS) → the avatar
   speaks back with live lip-sync.

## Repository layout

```
backend/                  Semester 1 — classifier service (:5000)
  app.py                  Flask API: POST /predict, GET /history
  train_model.py,
  cluster_model.py        offline training scripts → model.pkl, scaler.pkl
  avatar_service/         Semester 2 — conversational avatar service (:5001)
    avatar_app.py         Flask API: /api/session/{start,turn,end}, /api/health
    (see its README.md for the full file map and setup)
frontend/                 React app — reels player, dashboard, avatar check-in
SYSTEM_DESIGN.md          full system design document
```

## Not in this repo

Some files are excluded from version control (see [`.gitignore`](.gitignore))
because of size or privacy:

- `backend/model.pkl` (~1 GB) and `backend/interaction.csv` (~1.4 GB) — the
  trained classifier and its training data. A fresh clone cannot serve
  `POST /predict` until the model is regenerated with
  `python backend/train_model.py` (or the files are copied in manually).
- `backend/platform_service/models/` — faster-whisper weights, downloaded
  automatically on first run.
- `backend/platform_service/uploads/` — user-uploaded videos.
- `*.db` — SQLite databases (accounts, tokens, session history).

## Running the demo (single laptop, CPU-only)

Four processes:

```bash
# 1. Classifier service (:5000)
cd backend && python app.py

# 2. Avatar service (:5001) — see backend/avatar_service/README.md for setup
cd backend/avatar_service && pip install -r requirements.txt && python avatar_app.py

# 3. LM Studio — local server on :1234 with Qwen2.5-3B-Instruct (Q4) loaded
# (Ollama on :11434 also works — set LLM_BASE_URL / LLM_MODEL env vars, see config.py)

# 4. Frontend (:3000)
cd frontend && npm install && npm start
```

Then open http://localhost:3000 — watch a reels session, view your result,
and hit **“Talk about it with your companion.”**

## Ethical safety design

- The avatar's system prompt hard-forbids diagnosis and clinical claims.
- A **deterministic** crisis-keyword safety net scans every transcript
  *before* the LLM sees it; on a match the LLM is bypassed entirely, a fixed
  crisis-support message is returned, and the session ends.
- Sessions are hard-capped at 5 minutes / 14 turns.
- Conversation transcripts are not persisted; only the classifier's
  session history is stored.

## Status

- ✅ Semester 1 — classifier service, reels frontend, dashboard
- ✅ Semester 2 — avatar backend (STT → LLM → TTS → visemes), verified
  end-to-end with the real audio stack (Coqui VITS + espeak-ng, faster-whisper)
- ✅ Frontend — unified dark design system across all pages; 3D avatar
  check-in (three.js head with ARKit blendshapes, bundled locally in
  `frontend/public/models/`) with viseme-driven lip-sync and an automatic
  2D SVG fallback
- 🔜 Future work — Moshi full-duplex GPU migration (§9 of the design doc),
  phoneme-level visemes
