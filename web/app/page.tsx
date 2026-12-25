"use client";

import { FormEvent, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };

export default function Home() {
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next); setDraft(""); setBusy(true); setError("");
    try {
      const isCommand = text.startsWith("/");
      const res = await fetch(isCommand ? "/api/command" : "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-hunter-password": password },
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
        <p className="muted">Sign in to your private security research workspace.</p>
        <form onSubmit={e => { e.preventDefault(); if (password.trim()) setUnlocked(true); }}>
          <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Workspace password" autoComplete="current-password" required />
          <button type="submit">Enter workspace <span>→</span></button>
        </form>
        <p className="tiny">Your access password is sent only to the Hunter server.</p>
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
        <div className="sideBottom"><div className="online"><i/> API connection configured at deploy</div><button className="lock" onClick={() => { setUnlocked(false); setPassword(""); }}>Lock workspace</button></div>
      </aside>
      <section className="main">
        <header className="topbar"><div><span className="statusDot"/> PRIVATE SESSION <span className="slash">/</span> DEEPSEEK</div><span className="model">MODEL · DEEPSEEK API</span></header>
        <div className="conversation">
          {messages.length === 0 ? <div className="welcome">
            <div className="orb">H<span>/</span></div>
            <p className="eyebrow">AUTONOMOUS SECURITY RESEARCH</p>
            <h2>Find weaknesses.<br/><span>Prove them with evidence.</span></h2>
            <p className="muted intro">Ask Hunter to audit a codebase, investigate an exchange, review an API, or research a protocol. Use natural language; Hunter begins with public-source research and identifies the safest appropriate analysis method.</p>
            <div className="suggestions">
              {["Audit Binance and review its public security scope","Audit this repository for authentication and authorization flaws","Research the OKX API security documentation"].map(s => <button key={s} onClick={() => setDraft(s)}>{s}<span>↗</span></button>)}
            </div>
          </div> : <div className="messages">{messages.map((m,i) => <article className={m.role} key={i}><div className="avatar">{m.role === "user" ? "YOU" : "H/"}</div><div className="bubble"><div className="who">{m.role === "user" ? "YOU" : "HUNTER · DEEPSEEK"}</div><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.content}</p></div></article>)}{busy && <article className="assistant"><div className="avatar">H/</div><div className="bubble"><div className="who">HUNTER · DEEPSEEK</div><p className="typing">Thinking<span>.</span><span>.</span><span>.</span></p></div></article>}</div>}
        </div>
        <div className="composerWrap">
          {error && <div className="error">{error}</div>}
          <form className="composer" onSubmit={send}>
            <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement)?.requestSubmit(); } }} placeholder="Ask Hunter to audit, research or investigate... (Enter to send)" rows={2}/>
            <div className="composeFoot"><span>Authorized targets only · No live exploitation</span><button disabled={busy || !draft.trim()}>{busy ? "Working…" : "Send ↑"}</button></div>
          </form>
          <p className="disclaimer">AI output can be wrong. Verify findings and test only systems you own or are authorized to assess.</p>
        </div>
      </section>
    </main>
  );
}
