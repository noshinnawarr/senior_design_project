import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";

export default function Upload() {
  const nav = useNavigate();
  const fileInputRef = useRef(null);
  const stopPollingRef = useRef(false);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [caption, setCaption] = useState("");
  const [progress, setProgress] = useState(null); // null | 0-100
  const [processing, setProcessing] = useState(null); // null | {id} | {done: video}
  const [error, setError] = useState("");

  // stop the pipeline poll if the user navigates away mid-processing
  useEffect(() => () => { stopPollingRef.current = true; }, []);

  const pick = (f) => {
    if (!f) return;
    setFile(f);
    setError("");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(f));
  };

  const submit = async () => {
    if (!file) return;
    setError("");
    setProgress(0);
    const form = new FormData();
    form.append("file", file);
    form.append("caption", caption);
    try {
      const res = await api.post("/api/videos", form, {
        onUploadProgress: (e) =>
          setProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      });
      // Upload done — now the Stage-2 AI pipeline (transcribe + quiz
      // generation) runs server-side; poll until the video leaves 'processing'.
      setProgress(null);
      setProcessing({ id: res.data.video.id });
      pollPipeline(res.data.video.id);
    } catch (err) {
      setProgress(null);
      setError(err.response?.data?.error || "Upload failed — is the platform service running?");
    }
  };

  const pollPipeline = async (id) => {
    for (let i = 0; i < 240 && !stopPollingRef.current; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const res = await api.get(`/api/videos/${id}`);
        if (res.data.video.status !== "processing") {
          setProcessing({ done: res.data.video });
          return;
        }
      } catch {
        // transient — keep polling
      }
    }
  };

  const skipToFeed = () => {
    stopPollingRef.current = true;
    nav("/feed");
  };

  return (
    <div className="page" style={{ alignItems: "center" }}>
      <div className="container" style={{ maxWidth: 420 }}>
        <div className="float-in" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div>
            <p className="overline" style={{ color: "var(--accent)" }}>MindScroll</p>
            <h1 className="h1">Upload a video</h1>
          </div>
          <button className="btn btn--ghost" onClick={() => nav("/feed")} style={{ padding: "10px 16px" }}>
            ← Feed
          </button>
        </div>

        {processing ? (
          <div className="card float-in" style={{ textAlign: "center" }}>
            {processing.done ? (
              <>
                <span style={{ fontSize: 34, display: "block" }}>✅</span>
                <h2 style={{ margin: "10px 0 6px", fontSize: 18 }}>Posted!</h2>
                <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--text-dim)", lineHeight: 1.5 }}>
                  {processing.done.quiz_eligible
                    ? `Transcribed and quiz-ready — ${processing.done.quiz_question_count} comprehension questions were generated for attention probes.`
                    : "No usable speech was detected, so this video won't get comprehension probes — it'll play in the feed normally."}
                </p>
                <button className="btn btn--primary btn--block" onClick={() => nav("/feed")}>
                  Go to feed
                </button>
              </>
            ) : (
              <>
                <span style={{ fontSize: 34, display: "block", animation: "pulse-soft 1.4s ease-in-out infinite" }}>🧠</span>
                <h2 style={{ margin: "10px 0 6px", fontSize: 18 }}>Analyzing your video…</h2>
                <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--text-dim)", lineHeight: 1.5 }}>
                  Extracting audio, transcribing, and generating quiz questions with the
                  local AI. This happens once per upload and can take a few minutes —
                  the video appears in the feed when it's done.
                </p>
                <button className="btn btn--ghost btn--block" onClick={skipToFeed}>
                  Skip — it'll finish in the background
                </button>
              </>
            )}
          </div>
        ) : (
        <div className="card float-in float-in--d1">
          {/* Picker / preview */}
          {previewUrl ? (
            <video
              src={previewUrl}
              controls
              playsInline
              style={{
                width: "100%", maxHeight: 380, borderRadius: "var(--radius-sm)",
                background: "black", objectFit: "contain",
              }}
            />
          ) : (
            <button
              onClick={() => fileInputRef.current?.click()}
              style={{
                width: "100%", padding: "44px 20px", cursor: "pointer",
                border: "1.5px dashed var(--border-strong)", borderRadius: "var(--radius-sm)",
                background: "var(--bg-raised)", color: "var(--text-dim)",
                fontSize: 14, fontFamily: "var(--font)",
              }}
            >
              <span style={{ fontSize: 30, display: "block", marginBottom: 8 }}>🎬</span>
              Tap to choose a video
              <span style={{ display: "block", fontSize: 12, color: "var(--text-faint)", marginTop: 6 }}>
                mp4 · webm · mov · m4v — up to 200 MB
              </span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.m4v"
            style={{ display: "none" }}
            onChange={(e) => pick(e.target.files?.[0])}
          />

          {file && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
              <span style={{ fontSize: 12, color: "var(--text-faint)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB
              </span>
              <button
                onClick={() => fileInputRef.current?.click()}
                style={{ background: "none", border: "none", color: "var(--accent)", fontSize: 12, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
              >
                Change
              </button>
            </div>
          )}

          {/* Caption */}
          <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-dim)", margin: "16px 0 6px" }}>
            Caption
          </label>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, 300))}
            rows={3}
            placeholder="Say something about this video…"
            style={{
              width: "100%", padding: "12px 14px", resize: "vertical",
              borderRadius: "var(--radius-sm)", border: "1px solid var(--border-strong)",
              background: "var(--bg-raised)", color: "var(--text)",
              fontSize: 14, fontFamily: "var(--font)", outline: "none",
            }}
          />

          {error && <p style={{ margin: "10px 0 0", fontSize: 13, color: "var(--danger)" }}>{error}</p>}

          {progress !== null ? (
            <div style={{ marginTop: 16 }}>
              <div style={{ height: 8, borderRadius: 999, background: "var(--bg-raised)", overflow: "hidden" }}>
                <div style={{
                  height: "100%", width: `${progress}%`, transition: "width 0.2s",
                  background: "linear-gradient(90deg, var(--accent), var(--accent-strong))",
                }} />
              </div>
              <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--text-faint)", textAlign: "center" }}>
                Uploading… {progress}%
              </p>
            </div>
          ) : (
            <button
              className="btn btn--primary btn--block"
              style={{ marginTop: 16 }}
              disabled={!file}
              onClick={submit}
            >
              ⬆ Post video
            </button>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
