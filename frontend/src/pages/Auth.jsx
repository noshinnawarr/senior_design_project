import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setAuth } from "../api";

export default function Auth() {
  const nav = useNavigate();
  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api.post(`/api/auth/${mode}`, { username, password });
      setAuth(res.data.token, res.data.user);
      nav("/feed");
    } catch (err) {
      setError(
        err.response?.data?.error ||
        "Could not reach the platform service. Is it running on :5002?"
      );
      setBusy(false);
    }
  };

  const inputStyle = {
    width: "100%",
    padding: "13px 14px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border-strong)",
    background: "var(--bg-raised)",
    color: "var(--text)",
    fontSize: 14,
    fontFamily: "var(--font)",
    outline: "none",
  };

  return (
    <div className="page" style={{ alignItems: "center" }}>
      <div className="container" style={{ maxWidth: 400 }}>
        <div className="float-in" style={{ textAlign: "center", marginBottom: 22 }}>
          <div
            aria-hidden
            style={{
              width: 60, height: 60, margin: "0 auto 16px", borderRadius: 18,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 28,
              background: "linear-gradient(145deg, var(--accent), var(--accent-strong))",
              boxShadow: "0 12px 34px rgba(66,99,235,0.4)",
            }}
          >
            🌀
          </div>
          <p className="overline" style={{ color: "var(--accent)" }}>MindScroll</p>
          <h1 className="h1">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="sub">
            {mode === "login"
              ? "Sign in to your feed and session history."
              : "An account keys your uploads and attention history to you."}
          </p>
        </div>

        <form className="card float-in float-in--d1" onSubmit={submit}>
          <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-dim)", marginBottom: 6 }}>
            Username
          </label>
          <input
            style={inputStyle}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
          />
          <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-dim)", margin: "14px 0 6px" }}>
            Password
          </label>
          <input
            style={inputStyle}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />

          {error && (
            <p style={{ margin: "12px 0 0", fontSize: 13, color: "var(--danger)" }}>{error}</p>
          )}

          <button
            className="btn btn--primary btn--block"
            style={{ marginTop: 18 }}
            disabled={busy || !username || !password}
          >
            {busy ? "…" : mode === "login" ? "Sign in" : "Sign up"}
          </button>
        </form>

        <p className="float-in float-in--d2" style={{ textAlign: "center", fontSize: 13, color: "var(--text-dim)", marginTop: 16 }}>
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button
            onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}
            style={{
              background: "none", border: "none", padding: 0, cursor: "pointer",
              color: "var(--accent)", fontSize: 13, fontWeight: 600,
            }}
          >
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </div>
    </div>
  );
}
