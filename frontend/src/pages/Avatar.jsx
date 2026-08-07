import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import Avatar3D from "../components/Avatar3D";
import AvatarFace2D from "../components/AvatarFace2D";

const AVATAR_API = "http://127.0.0.1:5001";

// phase: connecting | speaking | listening | recording | processing | ended | error
const PHASE_LABEL = {
  connecting: "Waking up your companion…",
  speaking: "Speaking…",
  listening: "Tap the mic and talk",
  recording: "Listening — tap again to send",
  processing: "Thinking…",
  ended: "Session ended",
  error: "Couldn't reach the avatar service",
};

const END_STATUS_MESSAGE = {
  ended_time_limit: "Your check-in reached its time limit. Take care!",
  ended_crisis_redirect: "Please reach out to someone who can help right now. You deserve real support.",
  ended_explicit: "Session ended. See you next time!",
};

export default function Avatar() {
  const nav = useNavigate();
  const [phase, setPhase] = useState("connecting");
  const [endStatus, setEndStatus] = useState(null);
  const [captions, setCaptions] = useState([]); // {role: "user"|"avatar", text}
  const [use3D, setUse3D] = useState(true);     // falls back to 2D if the GLB can't load

  // current mouth-openness (0..1) — written by the playback loop, read every
  // frame by Avatar3D / AvatarFace2D, so React never re-renders at 60fps
  const mouthRef = useRef(0);

  const sessionIdRef = useRef(null);
  const audioRef = useRef(null);
  const rafRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const mountedRef = useRef(true);
  const transcriptRef = useRef(null);

  // ── session start ──────────────────────────────────────────────────────
  useEffect(() => {
    mountedRef.current = true;
    axios.post(`${AVATAR_API}/api/session/start`, {})
      .then((res) => {
        if (!mountedRef.current) return;
        sessionIdRef.current = res.data.session_id;
        setCaptions([{ role: "avatar", text: res.data.text }]);
        playReply(res.data, "active");
      })
      .catch(() => mountedRef.current && setPhase("error"));

    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafRef.current);
      if (audioRef.current) audioRef.current.pause();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      recorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
      if (sessionIdRef.current) {
        axios.post(`${AVATAR_API}/api/session/end/${sessionIdRef.current}`).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the transcript scrolled to the newest line
  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [captions]);

  // ── playback + viseme-driven mouth ─────────────────────────────────────
  function playReply(data, statusAfter) {
    setPhase("speaking");
    const audio = new Audio(`data:audio/wav;base64,${data.audio_base64}`);
    audioRef.current = audio;
    const visemes = data.visemes || [];

    const animate = () => {
      const nowMs = audio.currentTime * 1000;
      let open = 0;
      for (let i = visemes.length - 1; i >= 0; i--) {
        if (visemes[i].time_ms <= nowMs) { open = visemes[i].mouth_open; break; }
      }
      mouthRef.current = open;
      if (!audio.paused && !audio.ended) rafRef.current = requestAnimationFrame(animate);
    };

    const finish = () => {
      cancelAnimationFrame(rafRef.current);
      if (!mountedRef.current) return;
      mouthRef.current = 0;
      if (statusAfter === "active") setPhase("listening");
      else { setEndStatus(statusAfter); setPhase("ended"); }
    };

    audio.onended = finish;
    audio.onerror = finish;
    audio.play().then(() => { rafRef.current = requestAnimationFrame(animate); }).catch(finish);
  }

  // ── recording ──────────────────────────────────────────────────────────
  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        sendTurn(new Blob(chunksRef.current, { type: recorder.mimeType }));
      };
      recorder.start();
      setPhase("recording");
    } catch {
      setCaptions((c) => [...c, { role: "avatar", text: "I couldn't access your microphone — please allow mic access and try again." }]);
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setPhase("processing");
  }

  async function sendTurn(blob) {
    const form = new FormData();
    form.append("audio", blob, "turn.webm");
    try {
      const res = await axios.post(`${AVATAR_API}/api/session/turn/${sessionIdRef.current}`, form);
      if (!mountedRef.current) return;
      const { user_text, text, session_status } = res.data;
      setCaptions((c) => [...c, { role: "user", text: user_text }, { role: "avatar", text }]);
      playReply(res.data, session_status);
    } catch {
      if (mountedRef.current) setPhase("listening");
    }
  }

  function endSession() {
    if (audioRef.current) audioRef.current.pause();
    cancelAnimationFrame(rafRef.current);
    mouthRef.current = 0;
    axios.post(`${AVATAR_API}/api/session/end/${sessionIdRef.current}`).catch(() => {});
    setEndStatus("ended_explicit");
    setPhase("ended");
  }

  const micActive = phase === "recording";
  const speaking = phase === "speaking";
  const done = phase === "ended" || phase === "error";
  const ringColor = micActive ? "var(--danger)" : speaking ? "var(--success)" : "var(--border-strong)";

  return (
    <div className="page">
      <style>{`
        @keyframes mic-pulse {
          0% { box-shadow: 0 0 0 0 rgba(255, 107, 107, 0.45); }
          70% { box-shadow: 0 0 0 22px rgba(255, 107, 107, 0); }
          100% { box-shadow: 0 0 0 0 rgba(255, 107, 107, 0); }
        }
        @keyframes ring-breathe {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.35; }
        }
      `}</style>

      <div className="container" style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>

        {/* Header */}
        <div className="float-in" style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 20 }}>
          <div>
            <p className="overline">Check-in</p>
            <h1 className="h1">Your companion</h1>
          </div>
          <span className="badge">
            <span style={{
              width: 7, height: 7, borderRadius: "50%",
              background: done ? "var(--text-faint)" : "var(--success)",
              animation: done ? "none" : "pulse-soft 1.6s ease infinite",
            }} />
            {done ? "offline" : "live"}
          </span>
        </div>

        {/* Avatar stage */}
        <div className="float-in float-in--d1" style={{ position: "relative", width: 296, height: 296, marginTop: 4 }}>
          {/* status ring */}
          <div style={{
            position: "absolute", inset: 0, borderRadius: "50%",
            border: `2.5px solid ${ringColor}`,
            transition: "border-color 0.3s",
            animation: speaking || micActive ? "ring-breathe 1.4s ease infinite" : "none",
          }} />
          <div style={{
            position: "absolute", inset: 7, borderRadius: "50%", overflow: "hidden",
            background: "radial-gradient(circle at 50% 30%, #1c2440, #0e1322 75%)",
            border: "1px solid var(--border)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            {use3D ? (
              <Avatar3D mouthRef={mouthRef} size={282} onError={() => setUse3D(false)} />
            ) : (
              <AvatarFace2D mouthRef={mouthRef} size={230} />
            )}
          </div>
        </div>

        {/* Status line */}
        <p style={{ color: "var(--text-dim)", fontSize: 14, marginTop: 18, minHeight: 20, fontWeight: 500 }}>
          {phase === "ended" ? (END_STATUS_MESSAGE[endStatus] || PHASE_LABEL.ended) : PHASE_LABEL[phase]}
        </p>

        {/* Transcript */}
        <div
          ref={transcriptRef}
          className="card float-in float-in--d2"
          style={{ width: "100%", marginTop: 12, maxHeight: 190, overflowY: "auto", padding: "14px 16px" }}
        >
          {captions.length === 0 ? (
            <p style={{ margin: 0, fontSize: 14, color: "var(--text-faint)", animation: "pulse-soft 1.4s ease infinite" }}>
              Starting your conversation…
            </p>
          ) : (
            captions.map((c, i) => (
              <div key={i} style={{ marginBottom: i === captions.length - 1 ? 0 : 12 }}>
                <p style={{
                  margin: "0 0 3px", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.1em",
                  color: c.role === "user" ? "var(--accent)" : "var(--text-faint)",
                }}>
                  {c.role === "user" ? "YOU" : "COMPANION"}
                </p>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: c.role === "user" ? "var(--text-dim)" : "var(--text)" }}>
                  {c.text}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Controls */}
        <div className="float-in float-in--d3" style={{ display: "flex", gap: 14, marginTop: 24, alignItems: "center" }}>
          {done ? (
            <button className="btn btn--primary" onClick={() => nav("/dashboard")}>
              Back to dashboard
            </button>
          ) : (
            <>
              <button
                onClick={micActive ? stopRecording : startRecording}
                disabled={phase !== "listening" && !micActive}
                title={micActive ? "Stop and send" : "Start talking"}
                style={{
                  width: 76,
                  height: 76,
                  borderRadius: "50%",
                  border: "none",
                  cursor: (phase === "listening" || micActive) ? "pointer" : "default",
                  background: micActive
                    ? "linear-gradient(180deg, #ff6b6b, #e03131)"
                    : phase === "listening"
                      ? "linear-gradient(180deg, var(--accent), var(--accent-strong))"
                      : "var(--surface-2)",
                  color: "white",
                  fontSize: 28,
                  transition: "background 0.2s",
                  animation: micActive ? "mic-pulse 1.6s ease infinite" : "none",
                  boxShadow: phase === "listening" ? "0 8px 26px rgba(66,99,235,0.4)" : "none",
                }}
              >
                {micActive ? "■" : "🎙"}
              </button>
              <button className="btn btn--ghost" onClick={endSession}>End chat</button>
            </>
          )}
        </div>

        <p style={{ marginTop: 22, fontSize: 11.5, color: "var(--text-faint)", textAlign: "center", lineHeight: 1.6 }}>
          A supportive check-in, not therapy or diagnosis.
          <br />
          Conversations aren't saved after the session ends.
        </p>
      </div>
    </div>
  );
}
