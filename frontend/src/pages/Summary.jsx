import { useLocation, useNavigate } from "react-router-dom";

const LABEL_CONFIG = {
  Attentive: {
    color: "var(--attentive)",
    rgb: "81, 207, 102",
    icon: "🎯",
    reason: "You watched most content fully and actively engaged — liking, saving, or sharing. This is deep, intentional viewing.",
    tip: "Your attention span is strong. You're getting real value from the content you consume.",
  },
  Impulsive: {
    color: "var(--impulsive)",
    rgb: "252, 196, 25",
    icon: "⚡",
    reason: "You scrolled through videos quickly with minimal watch time and little to no engagement actions.",
    tip: "You're in a fast-scroll mode — browsing rather than watching. Try pausing on something that interests you.",
  },
  Distracted: {
    color: "var(--distracted)",
    rgb: "255, 107, 107",
    icon: "🌀",
    reason: "You watched a moderate amount but didn't engage deeply. You were present, but not fully focused.",
    tip: "Your attention drifted during viewing. Try reducing distractions or watching shorter sessions.",
  },
};

export default function Summary() {
  const { state } = useLocation();
  const nav = useNavigate();

  if (!state) {
    return (
      <div className="page" style={{ alignItems: "center" }}>
        <div className="card" style={{ textAlign: "center", maxWidth: 360 }}>
          <p style={{ margin: "0 0 16px", color: "var(--text-dim)" }}>No session data found.</p>
          <button className="btn btn--primary" onClick={() => nav("/")}>Go home</button>
        </div>
      </div>
    );
  }

  const { label, payload } = state;
  const cfg = LABEL_CONFIG[label] || LABEL_CONFIG.Distracted;
  const watchPct = Math.round((payload.watch_ratio || 0) * 100);

  const signals = [
    { name: "Liked",     value: !!payload.cvm_like, sub: "heart reaction" },
    { name: "Commented", value: !!payload.comment,  sub: "left a comment" },
    { name: "Saved",     value: !!payload.collect,  sub: "added to collection" },
    { name: "Shared",    value: !!payload.forward,  sub: "forwarded content" },
  ];

  return (
    <div className="page">
      <div className="container">

        <div className="float-in" style={{ marginBottom: 20 }}>
          <p className="overline">Session result</p>
          <h1 className="h1">Here's what we noticed</h1>
        </div>

        {/* Label hero card */}
        <div
          className="card float-in"
          style={{
            textAlign: "center",
            padding: "32px 24px",
            background: `linear-gradient(180deg, rgba(${cfg.rgb}, 0.14), rgba(${cfg.rgb}, 0.04)), var(--surface)`,
            border: `1px solid rgba(${cfg.rgb}, 0.35)`,
          }}
        >
          <div style={{ fontSize: 46, marginBottom: 10 }}>{cfg.icon}</div>
          <h2 style={{ margin: 0, fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em", color: cfg.color }}>
            {label}
          </h2>
          <p style={{ margin: "8px 0 0", fontSize: 13, color: "var(--text-dim)" }}>
            your attention pattern this session
          </p>
        </div>

        {/* Watch ratio meter */}
        <div className="card float-in float-in--d1">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
            <p className="overline" style={{ margin: 0 }}>Watch ratio</p>
            <span style={{ fontSize: 22, fontWeight: 800, color: cfg.color }}>{watchPct}%</span>
          </div>
          <div style={{ height: 8, borderRadius: 999, background: "var(--bg-raised)", overflow: "hidden" }}>
            <div style={{
              width: `${watchPct}%`,
              height: "100%",
              borderRadius: 999,
              background: `linear-gradient(90deg, rgba(${cfg.rgb},0.6), ${cfg.color})`,
              transition: "width 0.8s cubic-bezier(0.22, 1, 0.36, 1)",
            }} />
          </div>
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--text-faint)" }}>
            share of each video's duration you actually watched
          </p>
        </div>

        {/* Why this label */}
        <div className="card float-in float-in--d1">
          <p className="overline">Why this label</p>
          <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.65, color: "var(--text)" }}>{cfg.reason}</p>
          <p style={{
            margin: 0, fontSize: 13, lineHeight: 1.6, color: cfg.color,
            background: `rgba(${cfg.rgb}, 0.08)`,
            border: `1px solid rgba(${cfg.rgb}, 0.2)`,
            borderRadius: 10, padding: "10px 14px",
          }}>
            {cfg.tip}
          </p>
        </div>

        {/* Signal breakdown */}
        <div className="card float-in float-in--d2">
          <p className="overline">Your signals</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            {signals.map((s) => (
              <div key={s.name} style={{
                background: "var(--bg-raised)",
                border: `1px solid ${s.value ? "rgba(81,207,102,0.35)" : "var(--border)"}`,
                borderRadius: 10,
                padding: "12px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}>
                <div>
                  <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>{s.name}</p>
                  <p style={{ margin: 0, fontSize: 11, color: "var(--text-faint)" }}>{s.sub}</p>
                </div>
                <span style={{ fontSize: 15, color: s.value ? "var(--success)" : "var(--text-faint)" }}>
                  {s.value ? "✓" : "—"}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Talk to companion */}
        <button
          className="btn btn--primary btn--block float-in float-in--d3"
          onClick={() => nav("/avatar")}
          style={{ marginTop: 16, padding: "15px" }}
        >
          💬 Talk about it with your companion
        </button>

        {/* Actions */}
        <div className="float-in float-in--d3" style={{ display: "flex", gap: 10, marginTop: 10 }}>
          <button className="btn btn--ghost" style={{ flex: 1 }} onClick={() => nav("/reels")}>
            Watch again
          </button>
          <button className="btn btn--ghost" style={{ flex: 1 }} onClick={() => nav("/dashboard")}>
            View history
          </button>
        </div>
      </div>
    </div>
  );
}
