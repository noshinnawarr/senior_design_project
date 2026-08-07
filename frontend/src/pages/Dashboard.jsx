import { useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { api, isLoggedIn, currentUser, clearAuth, CLASSIFIER_URL } from "../api";

const LABEL_META = {
  Attentive:  { color: "var(--attentive)",  rgb: "81, 207, 102",  icon: "🎯" },
  Impulsive:  { color: "var(--impulsive)",  rgb: "252, 196, 25",  icon: "⚡" },
  Distracted: { color: "var(--distracted)", rgb: "255, 107, 107", icon: "🌀" },
};

export default function Dashboard() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const nav = useNavigate();

  // Logged-in users see their own history (platform service, keyed to the
  // account); otherwise fall back to the v1 global classifier history.
  const authed = isLoggedIn();
  useEffect(() => {
    const req = authed
      ? api.get("/api/sessions")
      : axios.get(`${CLASSIFIER_URL}/history`);
    req
      .then((res) => setHistory(res.data))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [authed]);

  const counts = history.reduce(
    (acc, h) => ({ ...acc, [h.label]: (acc[h.label] || 0) + 1 }),
    {}
  );
  const total = history.length;
  // history comes most-recent-first; show the last 14 sessions oldest→newest
  const trend = history.slice(0, 14).reverse();

  return (
    <div className="page">
      <div className="container container--wide">

        {/* Header */}
        <div className="float-in" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 24, gap: 12, flexWrap: "wrap" }}>
          <div>
            <p className="overline">Attention history</p>
            <h1 className="h1">
              {authed ? `@${currentUser()?.username}'s sessions` : "Your sessions"}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {authed && (
              <button
                className="btn btn--ghost"
                onClick={() => { api.post("/api/auth/logout").catch(() => {}); clearAuth(); nav("/auth"); }}
                style={{ padding: "10px 16px" }}
              >
                Sign out
              </button>
            )}
            <button className="btn btn--ghost" onClick={() => nav("/avatar")} style={{ padding: "10px 16px" }}>
              💬 Check-in
            </button>
            <button className="btn btn--primary" onClick={() => nav(authed ? "/feed" : "/reels")} style={{ padding: "10px 16px" }}>
              + New session
            </button>
          </div>
        </div>

        {/* Stats row */}
        {total > 0 && (
          <div className="float-in float-in--d1" style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 10,
            marginBottom: 14,
          }}>
            {["Attentive", "Distracted", "Impulsive"].map((lbl) => {
              const m = LABEL_META[lbl];
              const share = total ? Math.round(((counts[lbl] || 0) / total) * 100) : 0;
              return (
                <div key={lbl} className="card" style={{ textAlign: "center", padding: "16px 10px" }}>
                  <div style={{ fontSize: 20, marginBottom: 2 }}>{m.icon}</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: m.color }}>
                    {counts[lbl] || 0}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 2 }}>
                    {lbl} · {share}%
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recent trend strip */}
        {trend.length > 1 && (
          <div className="card float-in float-in--d1" style={{ marginBottom: 14 }}>
            <p className="overline">Recent trend</p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 64 }}>
              {trend.map((h, i) => {
                const m = LABEL_META[h.label] || LABEL_META.Distracted;
                const hgt = 18 + Math.round((h.watch_ratio || 0) * 46);
                return (
                  <div key={i} title={`${h.date} — ${h.label}`} style={{
                    flex: 1,
                    height: hgt,
                    borderRadius: 6,
                    background: `linear-gradient(180deg, ${m.color}, rgba(${m.rgb}, 0.35))`,
                    minWidth: 8,
                  }} />
                );
              })}
            </div>
            <p style={{ margin: "10px 0 0", fontSize: 11, color: "var(--text-faint)" }}>
              bar height = watch ratio · color = attention label · oldest → newest
            </p>
          </div>
        )}

        {/* History list */}
        {loading ? (
          <div className="card" style={{ textAlign: "center", color: "var(--text-faint)" }}>
            <span style={{ animation: "pulse-soft 1.4s ease infinite" }}>Loading your history…</span>
          </div>
        ) : error ? (
          <div className="card" style={{ textAlign: "center", padding: 36 }}>
            <p style={{ margin: "0 0 6px", fontWeight: 600 }}>Couldn't reach the classifier service</p>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-faint)" }}>
              Make sure the backend is running on port 5000, then refresh.
            </p>
          </div>
        ) : history.length === 0 ? (
          <div className="card float-in float-in--d2" style={{ textAlign: "center", padding: 44 }}>
            <div style={{ fontSize: 34, marginBottom: 10 }}>🌱</div>
            <p style={{ margin: "0 0 6px", fontWeight: 600 }}>No sessions yet</p>
            <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--text-faint)" }}>
              Watch a reels session to get your first attention result.
            </p>
            <button className="btn btn--primary" onClick={() => nav("/reels")}>Start watching</button>
          </div>
        ) : (
          <div className="float-in float-in--d2" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {history.map((item, i) => {
              const m = LABEL_META[item.label] || { color: "var(--text-dim)", rgb: "154,165,192", icon: "❓" };
              const pct = Math.round((item.watch_ratio || 0) * 100);
              return (
                <div key={i} className="card" style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "14px 18px",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <span aria-hidden style={{
                      fontSize: 18,
                      width: 40, height: 40, borderRadius: 12, flexShrink: 0,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      background: `rgba(${m.rgb}, 0.12)`,
                      border: `1px solid rgba(${m.rgb}, 0.3)`,
                    }}>{m.icon}</span>
                    <div>
                      <p style={{ margin: "0 0 2px", fontWeight: 700, fontSize: 14.5, color: m.color }}>
                        {item.label}
                      </p>
                      <p style={{ margin: 0, fontSize: 12, color: "var(--text-faint)" }}>
                        {item.date}
                      </p>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{pct}%</p>
                    <p style={{ margin: 0, fontSize: 11, color: "var(--text-faint)" }}>watched</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
