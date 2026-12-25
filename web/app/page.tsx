"use client";

import { FormEvent, useEffect, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };
type AuthStage = "password" | "setup" | "totp";

export default function Home() {
  const [unlocked, setUnlocked] = useState(false);
  const [stage, setStage] = useState<AuthStage>("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth", { cache: "no-store" }).then(r => r.json()).then(d => setUnlocked(!!d.authenticated)).catch(() => {});
  }, []);

  async function auth(action: string, extra: Record<string, string> = {}) {
    const res = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Authentication failed.");
    return data;
  }
  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (stage === "password") {
        const data = await auth("start", { password });
        setPassword("");
        if (data.stage === "setup") { setSecret(data.secret); setStage("setup"); }
        else setStage("totp");
      } else {
        await auth(stage === "setup" ? "verify-setup" : "verify-login", { code });
        setCode(""); setSecret(""); setUnlocked(true);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Authentication failed."); }
    finally { setBusy(false); }
  }
  async function logout() {
    try { await auth("logout"); } finally { setUnlocked(false); setStage("password"); setMessages([]); }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next); setDraft(""); setBusy(true); setError("");
    try {
      const isCommand = text.startsWith("/");
      const res = await fetch(isCommand ? "/api/command" : "/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isCommand ? { text } : { messages: next.slice(-20).map(m => ({ ...m, content: m.content.slice(0, 20000) })) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      setMessages([...next, { role: "assistant", content: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages(next);
    } finally { setBusy(false); }
  }

  if (!unlocked) return (
    <main className="gate">
      <div className="gateCard">
        <div className="mark">H<span>/</span></div>
        <p className="eyebrow">PRIVATE SECURITY WORKSPACE</p>
        <h1>HUNTER<span className="blue">.</span></h1>
        {stage === "password" ? <>
          <p className="muted">Enter your workspace password. Two-factor authentication is required for sign-in.</p>
          <form onSubmit={login}>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Workspace password" autoComplete="current-password" required />
            <button disabled={busy || !password}>{busy ? "Checking…" : "Continue →"}</button>
          </form>
        </> : <>
          {stage === "setup" ? <div className="muted">
            <p>**Set up Google Authenticator**</p>
            <p>In Google Authenticator, choose “Enter a setup key” and add this account:</p>
            <p><b>Account:</b> Hunter</p>
            <p><b>Setup key:</b></p>
            <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all", padding: 12 }}>{secret}</code>
            <p>Keep this key private. Enter the current 6-digit code below to finish setup.</p>
          </div> : <p className="muted">Open Google Authenticator and enter the current 6-digit Hunter code.</p>}
          <form onSubmit={login}>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6-digit authenticator code" required />
            <button disabled={busy || code.length !== 6}>{busy ? "Verifying…" : stage === "setup" ? "Enable 2FA" : "Verify and sign in"}</button>
          </form>
          {stage === "setup" && <p className="tiny">Google Authenticator-compatible TOTP · 30-second codes</p>}
        </>}
        {error && <p className="error">{error}</p>}
        <p className="tiny">Your authenticator secret is encrypted at rest. Never share your setup key or verification codes.</p>
      </div>
    </main>
  );

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brandIcon">H<span>/</span></div><div><b>HUNTER</b><small>SECURITY INTELLIGENCE</small></div></div>
        <button className="newChat" onClick={() => { setMessages([]); setError(""); }}>＋ <span>New conversation</span></button>
        <div className="sideLabel">WORKSPACE</div>
        <div className="sideItem active"><span className="dot"/> DeepSeek Assistant</div>
        <div className="sideItem mutedItem">◈ <span>Hunt runs</span><em>Coming next</em></div>
        <div className="sideItem mutedItem">▤ <span>Findings</span><em>Coming next</em></div>
        <div className="sideBottom"><div className="online"><i/> Authenticated session</div><button className="lock" onClick={logout}>Lock workspace</button></div>
      </aside>
      <section className="main">
        <header className="topbar"><div><span className="statusDot"/> PRIVATE SESSION <span className="slash">/</span> DEEPSEEK</div><span className="model">MODEL · DEEPSEEK API</span></header>
        <div className="conversation">
          {messages.length === 0 ? <div className="welcome">
            <div className="orb">H<span>/</span></div>
            <p className="eyebrow">AUTONOMOUS SECURITY RESEARCH</p>
            <h2>Hunt for weaknesses.<br/><span>Prove them with evidence.</span></h2>
            <p className="muted intro">Tell Hunter what to investigate in plain language. Try “Audit Binance”, “Research OKX security”, or ask it to review a repository. Public research starts without live testing; active tests require authorization.</p>
            <div className="suggestions">
              {["Audit Binance","Research OKX security","Review this repository for vulnerabilities"].map(s => <button key={s} onClick={() => setDraft(s)}>{s}<span>↗</span></button>)}
            </div>
          </div> : <div className="messages">{messages.map((m,i) => <article className={m.role} key={i}><div className="avatar">{m.role === "user" ? "YOU" : "H/"}</div><div className="bubble"><div className="who">{m.role === "user" ? "YOU" : "HUNTER · DEEPSEEK"}</div><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.content}</p></div></article>)}{busy && <article className="assistant"><div className="avatar">H/</div><div className="bubble"><div className="who">HUNTER · DEEPSEEK</div><p className="typing">Thinking<span>.</span><span>.</span><span>.</span></p></div></article>}</div>}
        </div>
        <div className="composerWrap">
          {error && <div className="error">{error}</div>}
          <form className="composer" onSubmit={send}>
            <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement)?.requestSubmit(); } }} placeholder="Message Hunter... (Enter to send, Shift + Enter for newline)" rows={2}/>
            <div className="composeFoot"><span>Defensive research · Authorized testing only</span><button disabled={busy || !draft.trim()}>{busy ? "Working…" : "Send ↑"}</button></div>
          </form>
          <p className="disclaimer">AI output can be wrong. Verify findings and test only systems you own or are authorized to assess.</p>
        </div>
      </section>
    </main>
  );
}
