"use client";

import { FormEvent, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };\ntype Approval = { id: string; target: string; instruction: string };

export default function Home() {
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");\n  const [approval, setApproval] = useState<Approval | null>(null);\n  const [approvalBusy, setApprovalBusy] = useState(false);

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
      setMessages([...next, { role: "assistant", content: data.reply }]);\n      if (data.approval) setApproval(data.approval as Approval);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages(next);
    } finally { setBusy(false); }
  }

  async function revokePersistentAccess() {\n    try {\n      const res = await fetch("/api/access", { method: "DELETE", headers: { "x-hunter-password": password } });\n      const data = await res.json(); if (!res.ok) throw new Error(data.error || "Could not revoke access.");\n      setMessages(prev => [...prev, { role: "assistant", content: data.message }]);\n    } catch (e) { setError(e instanceof Error ? e.message : "Could not revoke access."); }\n  }\n\n  async function decideAccess(decision: "once" | "always" | "decline") {\n    if (!approval || approvalBusy) return;\n    setApprovalBusy(true); setError("");\n    try {\n      const res = await fetch("/api/access", { method: "POST", headers: { "Content-Type": "application/json", "x-hunter-password": password }, body: JSON.stringify({ jobId: approval.id, decision }) });\n      const data = await res.json();\n      if (!res.ok) throw new Error(data.error || "Approval failed.");\n      setMessages(prev => [...prev, { role: "assistant", content: data.message }]);\n      setApproval(null);\n    } catch (e) { setError(e instanceof Error ? e.message : "Approval failed."); }\n    finally { setApprovalBusy(false); }\n  }\n\n  if (!unlocked) return (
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
        <div className="sideBottom"><div className="online"><i/> API connection configured at deploy</div><button className="lock" onClick={revokePersistentAccess}>Revoke persistent Codespace access</button><button className="lock" onClick={() => { setUnlocked(false); setPassword(""); }}>Lock workspace</button></div>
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
        {approval && <div className="approvalBackdrop" role="dialog" aria-modal="true" aria-labelledby="approvalTitle">\n          <div className="approvalCard">\n            <p className="eyebrow">CODESPACE ACCESS REQUEST</p>\n            <h2 id="approvalTitle">Allow Hunter to use your Codespace?</h2>\n            <p className="muted">Hunter is requesting execution access for this specific audit. Review the target and task before deciding.</p>\n            <div className="approvalDetail"><b>Target</b><span>targets/{approval.target}</span><b>Task</b><span>{approval.instruction}</span></div>\n            <div className="approvalActions">\n              <button disabled={approvalBusy} onClick={() => decideAccess("once")}>Allow once</button>\n              <button disabled={approvalBusy} onClick={() => decideAccess("always")}>Allow always</button>\n              <button className="decline" disabled={approvalBusy} onClick={() => decideAccess("decline")}>Decline</button>\n            </div>\n            <p className="tiny">Allow once applies only to this job. Allow always remains active until revoked in workspace settings.</p>\n          </div>\n        </div>}\n        <div className="composerWrap">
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
