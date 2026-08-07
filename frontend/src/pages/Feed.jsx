import { useRef, useEffect, useState, useCallback } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { api, videoSrc, CLASSIFIER_URL, currentUser } from "../api";

// v2 dual feed — full-viewport vertical scroll-snap (mobile-first, TikTok-like).
// Watch-time tracking is the same IntersectionObserver approach as the v1
// Reels page, but keyed by video id so signals survive tab switches.
export default function Feed() {
  const nav = useNavigate();
  const me = currentUser();

  const [tab, setTab] = useState("foryou"); // "foryou" | "following"
  const [videos, setVideos] = useState(null); // null = loading
  const [muted, setMuted] = useState(true);
  const [sending, setSending] = useState(false);

  // Session signals — refs so observer closures always see current values.
  const watchDataRef = useRef({});   // { videoId: { startMs, accumulatedSec } }
  const sessionLogsRef = useRef([]); // [{ videoId, watch_ratio }]
  const viewedRef = useRef(new Set());
  const followedRef = useRef(false); // did the user follow anyone this session?
  const engagementRef = useRef({});  // { videoId: { cvm_like, comment, forward, collect } }
  const [, forceRender] = useState(0);
  const bump = () => forceRender((n) => n + 1);

  // ── fetch feed for the active tab ────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setVideos(null);
    api
      .get(`/api/feed/${tab}`)
      .then((res) => {
        if (cancelled) return;
        setVideos(res.data.videos);
        // Seed like state from the backend so the heart reflects reality
        res.data.videos.forEach((v) => {
          engagementRef.current[v.id] = {
            ...(engagementRef.current[v.id] || {}),
            cvm_like: v.liked ? 1 : engagementRef.current[v.id]?.cvm_like || 0,
          };
        });
      })
      .catch(() => !cancelled && setVideos([]));
    return () => { cancelled = true; };
  }, [tab]);

  // ── watch-time helpers ───────────────────────────────────────────────────
  const flushVideo = useCallback((vidEl) => {
    const id = Number(vidEl.dataset.vid);
    const entry = watchDataRef.current[id];
    if (!entry || entry.startMs == null) return;
    const elapsed = (Date.now() - entry.startMs) / 1000;
    watchDataRef.current[id] = {
      accumulatedSec: (entry.accumulatedSec || 0) + elapsed,
      startMs: null,
    };
    const duration = vidEl.duration && isFinite(vidEl.duration) ? vidEl.duration : 10;
    const watch_ratio = Math.min(watchDataRef.current[id].accumulatedSec / duration, 1);
    sessionLogsRef.current.push({ videoId: id, watch_ratio });
  }, []);

  const flushAll = useCallback(() => {
    document.querySelectorAll("video[data-vid]").forEach(flushVideo);
  }, [flushVideo]);

  // ── IntersectionObserver: re-attach whenever the rendered list changes ───
  useEffect(() => {
    if (!videos || videos.length === 0) return;
    const videoEls = document.querySelectorAll("video[data-vid]");

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const vid = entry.target;
          const id = Number(vid.dataset.vid);
          if (entry.isIntersecting) {
            watchDataRef.current[id] = {
              ...(watchDataRef.current[id] || { accumulatedSec: 0 }),
              startMs: Date.now(),
            };
            vid.play().catch(() => {});
            if (!viewedRef.current.has(id)) {
              viewedRef.current.add(id);
              api.post(`/api/videos/${id}/view`).catch(() => {});
            }
          } else {
            vid.pause();
            flushVideo(vid);
          }
        });
      },
      { threshold: 0.75 }
    );

    videoEls.forEach((v) => observer.observe(v));
    return () => observer.disconnect();
  }, [videos, flushVideo]);

  const switchTab = (next) => {
    if (next === tab) return;
    flushAll(); // bank watch time from the outgoing tab
    setTab(next);
  };

  // ── engagement ───────────────────────────────────────────────────────────
  const toggleLocal = (videoId, key) => {
    const cur = engagementRef.current[videoId] || {};
    engagementRef.current[videoId] = { ...cur, [key]: cur[key] ? 0 : 1 };
    bump();
  };

  const toggleLike = async (video) => {
    toggleLocal(video.id, "cvm_like"); // optimistic
    try {
      const res = await api.post(`/api/videos/${video.id}/like`);
      setVideos((vs) =>
        vs.map((v) =>
          v.id === video.id ? { ...v, liked: res.data.liked, like_count: res.data.like_count } : v
        )
      );
    } catch {
      toggleLocal(video.id, "cvm_like"); // revert
    }
  };

  const toggleFollow = async (video) => {
    try {
      const res = await api.post(`/api/users/${video.uploader.id}/follow`);
      if (res.data.following) followedRef.current = true;
      setVideos((vs) =>
        vs.map((v) =>
          v.uploader.id === video.uploader.id
            ? { ...v, following_uploader: res.data.following }
            : v
        )
      );
    } catch { /* platform service unreachable — ignore */ }
  };

  // ── end session: aggregate signals → classifier → per-user history ───────
  const endSession = async () => {
    flushAll();
    const logs = sessionLogsRef.current;
    if (logs.length === 0) {
      nav("/");
      return;
    }

    // Average watch_ratio over the most recent log per video
    const latest = {};
    logs.forEach((l) => { latest[l.videoId] = l.watch_ratio; });
    const ratios = Object.values(latest);
    const avgWatch = ratios.reduce((s, r) => s + r, 0) / ratios.length;

    // OR-merge engagement across videos (same signal shape as v1 Reels)
    const merged = {
      cvm_like: 0, click: 1, comment: 0,
      follow: followedRef.current ? 1 : 0,
      collect: 0, forward: 0, hate: 0,
    };
    Object.values(engagementRef.current).forEach((eng) => {
      ["cvm_like", "comment", "collect", "forward"].forEach((k) => {
        if (eng[k]) merged[k] = 1;
      });
    });

    const payload = { watch_ratio: Number(avgWatch.toFixed(3)), ...merged };

    try {
      setSending(true);
      const res = await axios.post(`${CLASSIFIER_URL}/predict`, payload);
      // Key the scored session to this account (platform service). Best-effort:
      // the summary should still show even if the platform call fails.
      api.post("/api/sessions", { ...res.data, watch_ratio: payload.watch_ratio, payload }).catch(() => {});
      nav("/summary", { state: { ...res.data, payload, key: Date.now() } });
    } catch (err) {
      console.error("Prediction failed:", err);
      setSending(false);
      alert("Could not reach the classifier service. Make sure Flask is running on :5000.");
    }
  };

  // ── UI ───────────────────────────────────────────────────────────────────
  const overlayBtn = {
    background: "rgba(0,0,0,0.4)",
    border: "1px solid rgba(255,255,255,0.16)",
    color: "white",
    borderRadius: 999,
    cursor: "pointer",
    backdropFilter: "blur(6px)",
    fontFamily: "var(--font)",
  };

  return (
    <div style={{ height: "100dvh", background: "black", position: "relative", overflow: "hidden" }}>
      {/* Scroll container */}
      <div style={{
        height: "100%",
        overflowY: "scroll",
        scrollSnapType: "y mandatory",
        scrollbarWidth: "none",
        msOverflowStyle: "none",
      }}>
        {videos === null && (
          <CenterNote text="Loading your feed…" />
        )}

        {videos && videos.length === 0 && (
          <CenterNote
            text={tab === "following"
              ? "Nothing here yet — follow someone from the For You tab."
              : "No videos yet. Be the first to post!"}
            action={tab === "foryou" ? { label: "⬆ Upload a video", onClick: () => nav("/upload") } : null}
          />
        )}

        {videos && videos.map((v) => {
          const eng = engagementRef.current[v.id] || {};
          return (
            <div key={v.id} style={{ height: "100dvh", position: "relative", scrollSnapAlign: "start" }}>
              <video
                data-vid={v.id}
                src={videoSrc(v)}
                muted={muted}
                loop
                playsInline
                onClick={(e) => { setMuted((m) => !m); e.currentTarget.play().catch(() => {}); }}
                style={{ width: "100%", height: "100%", objectFit: "contain", background: "black" }}
              />

              {/* bottom gradient for legibility */}
              <div style={{
                position: "absolute", left: 0, right: 0, bottom: 0, height: 180,
                background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.7))",
                pointerEvents: "none",
              }} />

              {/* uploader + caption */}
              <div style={{ position: "absolute", left: 16, right: 90, bottom: 22, color: "white" }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>
                  @{v.uploader.username}
                  {v.is_own && <span style={{ fontWeight: 400, color: "rgba(255,255,255,0.6)" }}> · you</span>}
                </p>
                {v.caption && (
                  <p style={{ margin: "6px 0 0", fontSize: 13.5, lineHeight: 1.5, color: "rgba(255,255,255,0.85)" }}>
                    {v.caption}
                  </p>
                )}
                <p style={{ margin: "6px 0 0", fontSize: 11.5, color: "rgba(255,255,255,0.5)" }}>
                  {v.view_count} views{muted ? " · tap video for sound" : ""}
                </p>
              </div>

              {/* right action rail */}
              <div style={{
                position: "absolute", right: 10, bottom: 96,
                display: "flex", flexDirection: "column", gap: 14, alignItems: "center",
              }}>
                {!v.is_own && (
                  <button
                    onClick={() => toggleFollow(v)}
                    style={{
                      ...overlayBtn,
                      width: 58, padding: "8px 4px", fontSize: 11, fontWeight: 700,
                      borderColor: v.following_uploader ? "rgba(255,255,255,0.16)" : "var(--accent)",
                      color: v.following_uploader ? "rgba(255,255,255,0.7)" : "white",
                      background: v.following_uploader ? "rgba(0,0,0,0.4)" : "rgba(66,99,235,0.75)",
                    }}
                  >
                    {v.following_uploader ? "Following" : "+ Follow"}
                  </button>
                )}
                <RailBtn icon="❤️" active={!!eng.cvm_like} activeColor="#ff6b6b"
                  label={v.like_count > 0 ? String(v.like_count) : "Like"}
                  onClick={() => toggleLike(v)} />
                <RailBtn icon="💬" active={!!eng.comment} activeColor="#4dabf7"
                  label={eng.comment ? "Commented" : "Comment"}
                  onClick={() => toggleLocal(v.id, "comment")} />
                <RailBtn icon="🔁" active={!!eng.forward} activeColor="#51cf66"
                  label={eng.forward ? "Shared" : "Share"}
                  onClick={() => toggleLocal(v.id, "forward")} />
                <RailBtn icon="📌" active={!!eng.collect} activeColor="#fcc419"
                  label={eng.collect ? "Saved" : "Save"}
                  onClick={() => toggleLocal(v.id, "collect")} />
              </div>
            </div>
          );
        })}
      </div>

      {/* top bar overlay */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0,
        display: "flex", justifyContent: "space-between", alignItems: "center",
        padding: "14px 14px 26px",
        background: "linear-gradient(180deg, rgba(0,0,0,0.55), transparent)",
        pointerEvents: "none",
      }}>
        <button
          onClick={() => nav("/")}
          title="Home"
          style={{ ...overlayBtn, pointerEvents: "auto", width: 38, height: 38, fontSize: 17 }}
        >
          🌀
        </button>

        <div style={{ display: "flex", gap: 4, pointerEvents: "auto" }}>
          {[["following", "Following"], ["foryou", "For You"]].map(([key, label]) => (
            <button
              key={key}
              onClick={() => switchTab(key)}
              style={{
                background: "none", border: "none", cursor: "pointer",
                padding: "6px 10px", fontFamily: "var(--font)",
                fontSize: 15, fontWeight: 700,
                color: tab === key ? "white" : "rgba(255,255,255,0.55)",
                borderBottom: tab === key ? "2.5px solid white" : "2.5px solid transparent",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          className="btn btn--danger"
          onClick={endSession}
          disabled={sending}
          style={{ pointerEvents: "auto", padding: "9px 14px", fontSize: 13 }}
        >
          {sending ? "Scoring…" : "End"}
        </button>
      </div>

      {/* floating upload button */}
      <button
        onClick={() => nav("/upload")}
        title={`Upload as @${me?.username || "me"}`}
        style={{
          ...overlayBtn,
          position: "absolute", right: 14, bottom: 24,
          width: 48, height: 48, fontSize: 22,
          background: "linear-gradient(145deg, var(--accent), var(--accent-strong))",
          border: "none", boxShadow: "0 8px 24px rgba(66,99,235,0.5)",
        }}
      >
        ＋
      </button>
    </div>
  );
}

function CenterNote({ text, action }) {
  return (
    <div style={{
      height: "100dvh", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: 16, padding: 30,
      color: "rgba(255,255,255,0.7)", textAlign: "center", fontSize: 14.5, lineHeight: 1.6,
    }}>
      <span>{text}</span>
      {action && (
        <button className="btn btn--primary" onClick={action.onClick}>{action.label}</button>
      )}
    </div>
  );
}

function RailBtn({ icon, active, activeColor, onClick, label }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: active ? "rgba(0,0,0,0.55)" : "rgba(0,0,0,0.35)",
        border: `1px solid ${active ? activeColor : "rgba(255,255,255,0.14)"}`,
        cursor: "pointer",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
        padding: "8px 6px", borderRadius: 14, width: 58,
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
        fontSize: 10, fontWeight: 600, transition: "color 0.2s",
      }}>
        {label}
      </span>
    </button>
  );
}
