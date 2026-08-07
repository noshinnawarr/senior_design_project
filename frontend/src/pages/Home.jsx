import { useNavigate } from "react-router-dom";

const FEATURES = [
  {
    icon: "🎞️",
    title: "Watch",
    text: "Scroll a short reels session while MindScroll quietly records your interaction signals.",
  },
  {
    icon: "🧠",
    title: "Understand",
    text: "A trained classifier reads the session and names your pattern — Attentive, Distracted, or Impulsive.",
  },
  {
    icon: "💬",
    title: "Talk it through",
    text: "A spoken check-in with your companion offers one evidence-based strategy suited to your pattern.",
  },
];

export default function Home() {
  const nav = useNavigate();

  return (
    <div className="page" style={{ alignItems: "center" }}>
      <div className="container" style={{ textAlign: "center" }}>

        {/* Brand */}
        <div className="float-in">
          <div
            aria-hidden
            style={{
              width: 72,
              height: 72,
              margin: "0 auto 20px",
              borderRadius: 22,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 34,
              background: "linear-gradient(145deg, var(--accent), var(--accent-strong))",
              boxShadow: "0 14px 40px rgba(66,99,235,0.4)",
            }}
          >
            🌀
          </div>
          <p className="overline" style={{ color: "var(--accent)" }}>MindScroll</p>
          <h1 style={{ margin: "0 0 12px", fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.15 }}>
            Know how you scroll.
            <br />
            <span style={{ color: "var(--text-dim)" }}>Then talk about it.</span>
          </h1>
          <p className="sub" style={{ maxWidth: 400, margin: "0 auto" }}>
            A behavioral-awareness companion for students — not a diagnostic
            tool. It notices your attention pattern and checks in with a warm,
            spoken conversation.
          </p>
        </div>

        {/* CTAs */}
        <div
          className="float-in float-in--d1"
          style={{ display: "flex", gap: 12, justifyContent: "center", margin: "28px 0 40px" }}
        >
          <button className="btn btn--primary" onClick={() => nav("/feed")}>
            ▶ Open your feed
          </button>
          <button className="btn btn--ghost" onClick={() => nav("/reels")}>
            Demo session
          </button>
          <button className="btn btn--ghost" onClick={() => nav("/dashboard")}>
            History
          </button>
        </div>

        {/* How it works */}
        <div style={{ display: "grid", gap: 12, textAlign: "left" }}>
          {FEATURES.map((f, i) => (
            <div key={f.title} className={`card float-in float-in--d${i + 1}`} style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
              <div
                aria-hidden
                style={{
                  fontSize: 22,
                  width: 44,
                  height: 44,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 12,
                  background: "var(--accent-soft)",
                  border: "1px solid var(--border-strong)",
                }}
              >
                {f.icon}
              </div>
              <div>
                <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: 15 }}>
                  <span style={{ color: "var(--text-faint)", marginRight: 8 }}>{i + 1}</span>
                  {f.title}
                </p>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "var(--text-dim)" }}>{f.text}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="float-in float-in--d3" style={{ marginTop: 32, fontSize: 12, color: "var(--text-faint)", lineHeight: 1.6 }}>
          MindScroll never makes clinical claims and always defers serious
          concerns to real professional help.
        </p>
      </div>
    </div>
  );
}
