import React, { useState } from "react";
import { api, session } from "../api.js";
import { Icon, Logo, Wordmark } from "../components/ui.jsx";

const ROLES = [
  ["importer", "Importer", "Orders and pays", "box"],
  ["manufacturer", "Manufacturer", "Makes the pulp", "factory"],
  ["inspector", "Inspection agency", "Checks quality", "flask"],
  ["shipper", "Shipping company", "Transports goods", "truck"],
  ["bank", "Bank", "Holds the escrow", "coin"],
  ["admin", "Network admin", "Runs the network", "shield"],
];

export default function Login({ onLogin, onBack, health }) {
  const [username, setUsername] = useState("importer");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await api("/auth/login", { method: "POST", body: { username: username.trim(), password } });
      session.set(r);
      onLogin(r.user);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  return (
    <div className="signin-page">
      <div className="signin-box card">
        <button className="link back" onClick={onBack}><Icon name="back" size={16} /> Back to home</button>
        <div className="brand dark" style={{ margin: "6px 0 18px" }}><Logo size={42} /><Wordmark /></div>
        <h2>Sign in</h2>
        <p className="muted">Choose who you are, enter the password, and press Sign in.</p>
        <div className="tiles">
          {ROLES.map(([u, name, what, ico]) => (
            <button key={u} type="button" className={`tile ${username === u ? "on" : ""}`} onClick={() => setUsername(u)}>
              <Icon name={ico} size={22} /><span><strong>{name}</strong><small>{what}</small></span>
            </button>
          ))}
        </div>
        <form onSubmit={submit}>
          <label className="field"><span className="label">Username</span>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
          </label>
          <label className="field"><span className="label">Password</span>
            <input className="input" type="password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          {error && <div className="note bad"><Icon name="alert" /> <div>{error}</div></div>}
          <button className="btn primary big wide" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <div className={`status-line ${health?.ok ? "ok" : "bad"}`}>
          <span className="dotlive" />
          {health == null ? "Checking the system…" : health.ok ? `Blockchain online, block #${health.block}` : "Blockchain or backend is not ready yet"}
        </div>
      </div>
    </div>
  );
}
