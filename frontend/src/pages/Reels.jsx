import { useRef, useEffect, useState, useCallback } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";

export default function Reels() {
  const nav = useNavigate();
  const containerRef = useRef(null);

  // Per-video watch tracking stored in a ref so the observer closure always
  // sees the latest value without stale state issues.
  const watchDataRef = useRef({});   // { index: { startMs, accumulatedSec } }
  const sessionLogsRef = useRef([]); // array of { watch_ratio, videoIndex }

  // Per-video engagement (like/collect/comment/forward) stored per video index
  const [engagementMap, setEngagementMap] = useState({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [sending, setSending] = useState(false);

  const videos = [
    "/videos/1.mp4",
    "/videos/2.mp4",
    "/videos/3.mp4",
    "/videos/4.mp4",
  ];

  // ── Intersection observer: tracks real watch time per video ──────────────
  useEffect(() => {
    const videoEls = document.querySelectorAll("video[data-index]");

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const vid   = entry.target;
          const index = Number(vid.dataset.index);

          if (entry.isIntersecting) {
            // Video entered viewport: record start time, start playback
            watchDataRef.current[index] = {
              ...(watchDataRef.current[index] || { accumulatedSec: 0 }),
              startMs: Date.now(),
            };
            setActiveIndex(index);
            vid.play().catch(() => {});
          } else {
            // Video left viewport: accumulate time watched, pause
            vid.pause();

            const entry2 = watchDataRef.current[index];
            if (!entry2 || entry2.startMs == null) return;

            const elapsed = (Date.now() - entry2.startMs) / 1000;
            watchDataRef.current[index] = {
              accumulatedSec: (entry2.accumulatedSec || 0) + elapsed,
              startMs: null,
            };

            // Compute watch_ratio against actual video duration
            const duration = vid.duration && isFinite(vid.duration)
              ? vid.duration
              : 10; // fallback if metadata not yet loaded

            const totalWatched = watchDataRef.current[index].accumulatedSec;
            const watch_ratio  = Math.min(totalWatched / duration, 1);

            sessionLogsRef.current.push({ videoIndex: index, watch_ratio });
          }
        });
      },
      { threshold: 0.75 }   // video must be 75 % visible to count as "watched"
    );

    videoEls.forEach((v) => observer.observe(v));
    return () => observer.disconnect();
  }, []);

  // ── Toggle engagement action for the currently visible video ─────────────
  const toggle = useCallback((videoIndex, key) => {
    setEngagementMap((prev) => {
      const current = prev[videoIndex] || {};
      return {
        ...prev,
        [videoIndex]: {
          ...current,
          [key]: current[key] ? 0 : 1,
        },
      };
    });
  }, []);

  // ── End session: average all signals and POST to /predict ────────────────
  const endSession = async () => {
    // Flush any video still in viewport (still being watched)
    document.querySelectorAll("video[data-index]").forEach((vid) => {
      const index = Number(vid.dataset.index);
      const entry = watchDataRef.current[index];
      if (entry?.startMs != null) {
        const elapsed = (Date.now() - entry.startMs) / 1000;
        watchDataRef.current[index] = {
          accumulatedSec: (entry.accumulatedSec || 0) + elapsed,
          startMs: null,
        };
        const duration = vid.duration && isFinite(vid.duration) ? vid.duration : 10;
        const watch_ratio = Math.min(
          watchDataRef.current[index].accumulatedSec / duration, 1
        );
        sessionLogsRef.current.push({ videoIndex: index, watch_ratio });
      }
    });

    const logs = sessionLogsRef.current;
    if (logs.length === 0) return;

    // Average watch_ratio across all videos seen
    const avgWatch = logs.reduce((s, l) => s + l.watch_ratio, 0) / logs.length;

    // Merge engagement across all videos (OR logic: if liked any video, cvm_like=1)
    const merged = {
      cvm_like: 0, click: 1, comment: 0,
      follow: 0,   collect: 0, forward: 0, hate: 0,
    };
    Object.values(engagementMap).forEach((vidEng) => {
      Object.keys(merged).forEach((k) => {
        if (k !== "click" && vidEng[k]) merged[k] = 1;
      });
    });

    const payload = {
      watch_ratio: Number(avgWatch.toFixed(3)),
      ...merged,
    };

    try {
      setSending(true);
      const res = await axios.post("http://127.0.0.1:5000/predict", payload);
      nav("/summary", { state: { ...res.data, payload, key: Date.now() } });
    } catch (err) {
      console.error("Prediction failed:", err);
      setSending(false);
      alert("Could not reach server. Make sure Flask is running.");
    }
  };

  return (
    <div style={{
      height: "100vh",
      background:
        "radial-gradient(1000px 500px at 85% -10%, rgba(92,124,250,0.08), transparent 60%), var(--bg)",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      overflow: "hidden",
    }}>
      {/* Top bar */}
      <div style={{
        width: "100%",
        maxWidth: 720,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "16px 20px",
        flexShrink: 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span aria-hidden style={{
            width: 32, height: 32, borderRadius: 10, fontSize: 16,
            display: "flex", alignItems: "center", justifyContent: "center",
            background: "linear-gradient(145deg, var(--accent), var(--accent-strong))",
          }}>🌀</span>
          <div>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Reels session</p>
            <p style={{ margin: 0, fontSize: 11, color: "var(--text-faint)" }}>
              watching {activeIndex + 1} of {videos.length}
            </p>
          </div>
        </div>
        <button className="btn btn--danger" onClick={endSession} disabled={sending} style={{ padding: "10px 18px" }}>
          {sending ? "Scoring…" : "End session"}
        </button>
      </div>

      {/* Phone-style reel container */}
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", paddingBottom: 18 }}>
        <div style={{ position: "relative", height: "100%" }}>
          <div
            ref={containerRef}
            style={{
              height: "100%",
              width: 360,
              overflowY: "scroll",
              scrollSnapType: "y mandatory",
              borderRadius: 24,
              background: "black",
              border: "1px solid var(--border-strong)",
              boxShadow: "var(--shadow)",
              position: "relative",
              scrollbarWidth: "none",          // hide scrollbar Firefox
              msOverflowStyle: "none",         // hide scrollbar IE
            }}
          >
            {videos.map((src, index) => {
              const eng = engagementMap[index] || {};
              return (
                <div
                  key={index}
                  style={{
                    height: "100%",
                    position: "relative",
                    scrollSnapAlign: "start",
                    flexShrink: 0,
                  }}
                >
                  <video
                    data-index={index}
                    muted
                    loop
                    playsInline
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  >
                    <source src={src} type="video/mp4" />
                  </video>

                  {/* bottom gradient for legibility */}
                  <div style={{
                    position: "absolute", left: 0, right: 0, bottom: 0, height: 140,
                    background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.65))",
                    pointerEvents: "none",
                  }} />

                  {/* Right-side action buttons — scoped to THIS video */}
                  <div style={{
                    position: "absolute",
                    right: 10,
                    bottom: 88,
                    display: "flex",
                    flexDirection: "column",
                    gap: 14,
                    alignItems: "center",
                  }}>
                    <ActionBtn
                      icon="❤️"
                      active={!!eng.cvm_like}
                      activeColor="#ff6b6b"
                      onClick={() => toggle(index, "cvm_like")}
                      label={eng.cvm_like ? "Liked" : "Like"}
                    />
                    <ActionBtn
                      icon="💬"
                      active={!!eng.comment}
                      activeColor="#4dabf7"
                      onClick={() => toggle(index, "comment")}
                      label={eng.comment ? "Commented" : "Comment"}
                    />
                    <ActionBtn
                      icon="🔁"
                      active={!!eng.forward}
                      activeColor="#51cf66"
                      onClick={() => toggle(index, "forward")}
                      label={eng.forward ? "Shared" : "Share"}
                    />
                    <ActionBtn
                      icon="📌"
                      active={!!eng.collect}
                      activeColor="#fcc419"
                      onClick={() => toggle(index, "collect")}
                      label={eng.collect ? "Saved" : "Save"}
                    />
                  </div>

                  {/* Video index badge */}
                  <div style={{
                    position: "absolute",
                    bottom: 14,
                    left: 14,
                    color: "rgba(255,255,255,0.75)",
                    fontSize: 12,
                    fontWeight: 600,
                    background: "rgba(0,0,0,0.45)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    padding: "4px 10px",
                    borderRadius: 999,
                    backdropFilter: "blur(6px)",
                  }}>
                    {index + 1} / {videos.length}
                  </div>
                </div>
              );
            })}
          </div>

          {/* progress dots */}
          <div style={{
            position: "absolute",
            left: -22,
            top: "50%",
            transform: "translateY(-50%)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}>
            {videos.map((_, i) => (
              <span key={i} style={{
                width: 6,
                height: i === activeIndex ? 20 : 6,
                borderRadius: 999,
                background: i === activeIndex ? "var(--accent)" : "var(--border-strong)",
                transition: "all 0.25s ease",
              }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Small reusable action button ─────────────────────────────────────────────
function ActionBtn({ icon, active, activeColor, onClick, label }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: active ? "rgba(0,0,0,0.55)" : "rgba(0,0,0,0.35)",
        border: `1px solid ${active ? activeColor : "rgba(255,255,255,0.14)"}`,
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 2,
        padding: "8px 6px",
        borderRadius: 14,
        width: 58,
        backdropFilter: "blur(6px)",
        transition: "border-color 0.2s, background 0.2s",
      }}
    >
      <span style={{
        fontSize: 24,
        filter: active ? `drop-shadow(0 0 8px ${activeColor})` : "grayscale(35%)",
        transition: "filter 0.2s",
      }}>
        {icon}
      </span>
      <span style={{
        color: active ? activeColor : "rgba(255,255,255,0.75)",
        fontSize: 10,
        fontWeight: 600,
        transition: "color 0.2s",
      }}>
        {label}
      </span>
    </button>
  );
}
