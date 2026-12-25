"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { AgentAvatar, JobActivity, TypingDots, readReply, useJobs } from "./activity";
import "./chat.css";

type Message = { role: "user" | "assistant"; content: string };
type AuthStage = "password" | "setup" | "totp" | "recovery";
type ApprovalRequest = { id: string; target: string; instruction: string };
type Conversation = { id: string; title: string; created_at: string; updated_at: string };
type Memory = { id: string; content: string; category: string; importance: number; active: boolean };

export default function Home() {
  const [unlocked, setUnlocked] = useState(false);
  const [stage, setStage] = useState<AuthStage>("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [otpUri, setOtpUri] = useState("");
  const [qrData, setQrData] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [deviceList, setDeviceList] = useState<any[]>([]);
  const [showDevices, setShowDevices] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [accessMode, setAccessMode] = useState<"denied" | "always">("denied");
  const [accessBusy, setAccessBusy] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [showMemories, setShowMemories] = useState(false);
  const [memoryCollapsed, setMemoryCollapsed] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [memorySettings, setMemorySettings] = useState({ enabled: true, auto_save: true });
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [activity, setActivity] = useState("");
  const { jobs, track, stale } = useJobs(unlocked);
  const endRef = useRef<HTMLDivElement>(null);
  const lastJob = jobs[jobs.length - 1];

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, activity, lastJob?.status, lastJob?.steps.length]);

  useEffect(() => {
    if (!otpUri) { setQrData(""); return; }
    QRCode.toDataURL(otpUri, { width: 220, margin: 1 }).then(setQrData).catch(() => setQrData(""));
  }, [otpUri]);

  useEffect(() => {
    fetch("/api/auth", { cache: "no-store" }).then(r => r.json()).then(d => setUnlocked(!!d.authenticated)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    refreshConversations();
    fetch("/api/codespace-access", { cache: "no-store" }).then(r => r.json()).then(d => { if (d.mode === "always" || d.mode === "denied") setAccessMode(d.mode); }).catch(() => {});
  }, [unlocked]);

  async function refreshConversations() {
    const res = await fetch("/api/conversations", { cache: "no-store" });
    const data = await res.json();
    if (res.ok) setConversations(data.conversations || []);
  }
  async function newConversation() {
    setError("");
    try {
      const res = await fetch("/api/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "New conversation" }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create conversation.");
      setConversationId(data.conversation.id); setMessages([]); setDraft(""); await refreshConversations();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create conversation."); }
  }
  async function openConversation(id: string) {
    setError("");
    try {
      const res = await fetch("/api/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not open conversation.");
      setConversationId(id); setMessages((data.messages || []).map((m: Message) => ({ role: m.role, content: m.content })));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not open conversation."); }
  }
  async function openMemoryManager() {
    setMemoryBusy(true); setError("");
    try {
      const res = await fetch("/api/memories", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load memory.");
      setMemories(data.memories || []); setMemorySettings(data.settings || { enabled: true, auto_save: true }); setMemoryCollapsed(false); setShowMemories(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load memory."); }
    finally { setMemoryBusy(false); }
  }
  async function updateMemory(id: string, patch: Record<string, unknown>) {
    const res = await fetch("/api/memories", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...patch }) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || "Could not update memory.");
    setMemories(old => old.map(m => m.id === id ? { ...m, ...patch } as Memory : m));
  }
  async function changeMemorySettings(patch: Partial<typeof memorySettings>) {
    const next = { ...memorySettings, ...patch }; setMemorySettings(next);
    const res = await fetch("/api/memories", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "settings", enabled: next.enabled, autoSave: next.auto_save }) });
    const data = await res.json(); if (!res.ok) { setMemorySettings(memorySettings); throw new Error(data.error || "Could not update memory settings."); }
    setMemorySettings(data.settings);
  }
  async function deleteMemory(id?: string) {
    const res = await fetch("/api/memories" + (id ? "?id=" + encodeURIComponent(id) : ""), { method: "DELETE" });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || "Could not delete memory.");
    setMemories(old => id ? old.filter(m => m.id !== id) : []);
  }
  async function deleteConversation(id: string) {
    if (!window.confirm("Delete this conversation and its messages?")) return;
    const res = await fetch("/api/conversations?id=" + encodeURIComponent(id), { method: "DELETE" });
    const data = await res.json(); if (!res.ok) { setError(data.error || "Could not delete conversation."); return; }
    if (conversationId === id) { setConversationId(null); setMessages([]); }
    await refreshConversations();
  }

  async function auth(action: string, extra: Record<string, string> = {}) {
    const res = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Authentication failed.");
    return data;
  }
  async function resetAuthenticator() {
    if (!window.confirm("Reset the current authenticator enrollment? The old authenticator and recovery codes will stop working, and trusted devices will be revoked.")) return;
    const resetPassword = window.prompt("Enter your Hunter workspace password to authorize a new authenticator setup.");
    if (!resetPassword) return;
    setBusy(true); setError("");
    try {
      const data = await auth("reset-setup", { password: resetPassword });
      setSecret(data.secret); setOtpUri(data.uri); setCode(""); setStage("setup");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset authenticator setup.");
    } finally { setBusy(false); }
  }
  async function login(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (stage === "password") {
        const data = await auth("start", { password });
        setPassword("");
        if (data.authenticated) { setUnlocked(true); return; }
        if (data.stage === "setup") { setSecret(data.secret); setOtpUri(data.uri); setStage("setup"); }
        else setStage("totp");
      } else if (stage === "setup") {
        const data = await auth("verify-setup", { code });
        setCode(""); setSecret(""); setOtpUri("");
        const generated = Array.isArray(data.recoveryCodes) ? data.recoveryCodes : [];
        if (generated.length) setRecoveryCodes(generated);
        else setUnlocked(true);
      } else if (stage === "recovery") {
        await auth("verify-login", { recoveryCode: code });
        setCode(""); setUnlocked(true);
      } else {
        await auth("verify-login", { code });
        setCode(""); setUnlocked(true);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Authentication failed."); }
    finally { setBusy(false); }
  }
  async function decideAccess(action: "allow-once" | "allow-always" | "decline" | "revoke") {
    setAccessBusy(true); setError("");
    try {
      const res = await fetch("/api/codespace-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, jobId: approval?.id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update Codespace permission.");
      if (data.mode === "always" || data.mode === "denied") setAccessMode(data.mode);
      if (action !== "revoke") { setApproval(null); setMessages(old => [...old, { role: "assistant", content: action === "decline" ? "Codespace access declined. The job was blocked." : action === "allow-once" ? "One-time permission granted for this job." : "Persistent Codespace access enabled. You can revoke it from the workspace header." }]); }
    } catch (err) { setError(err instanceof Error ? err.message : "Permission update failed."); }
    finally { setAccessBusy(false); }
  }
  async function loadDevices() {
    const res = await fetch("/api/devices", { cache: "no-store" }); const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load devices.");
    setDeviceList(data.devices || []); setShowDevices(true);
  }
  async function revokeDevice(id: string) {
    const res = await fetch("/api/devices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || "Could not revoke device.");
    if (data.currentDevice) { setUnlocked(false); setShowDevices(false); setStage("password"); setMessages([]); return; }
    await loadDevices();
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
      setActivity(isCommand ? "Running the command..." : "Sending...");
      const res = await fetch(isCommand ? "/api/command" : "/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify(isCommand ? { text } : { conversationId, messages: next.slice(-20).map(m => ({ ...m, content: m.content.slice(0, 20000) })) })
      });
      const data = await readReply(res, setActivity);
      setMessages([...next, { role: "assistant", content: data.reply }]);
      if (typeof data.conversationId === "string") setConversationId(data.conversationId);
      if (!isCommand) refreshConversations();
      if (typeof data.job?.id === "string") track(data.job.id);
      if (data.approvalRequest && typeof data.approvalRequest.id === "string") setApproval(data.approvalRequest as ApprovalRequest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages(next);
    } finally { setBusy(false); setActivity(""); }
  }

  if (!unlocked) return (
    <main className="gate">
      <div className="gateCard">
        <div className="gateGhost" aria-hidden="true"><svg className="gateGhostFilters" width="0" height="0" aria-hidden="true"><filter id="gateClothRipple" x="-12%" y="-12%" width="124%" height="124%"><feTurbulence type="fractalNoise" baseFrequency="0.018 0.035" numOctaves="2" seed="7" result="fabricNoise"><animate attributeName="baseFrequency" values="0.018 0.035;0.024 0.041;0.018 0.035" dur="5.8s" repeatCount="indefinite" /></feTurbulence><feDisplacementMap in="SourceGraphic" in2="fabricNoise" scale="1.8" xChannelSelector="R" yChannelSelector="G" /></filter></svg><img className="gateGhostShadow" src="/hunter-ui-assets/agent/hunter-shadow.png" alt="" /><img className="gateGhostBody" src="/hunter-ui-assets/agent/hunter-body.png" alt="" /></div>
        <p className="eyebrow">PRIVATE SECURITY WORKSPACE</p>
        <h1>HUNTER<span className="blue">.</span></h1>
        {recoveryCodes.length > 0 ? <div className="muted"><h3>Save your recovery codes</h3><p>Each code works once if you lose access to Google Authenticator. Store them somewhere private. They will not be shown again.</p><div className="recoveryGrid">{recoveryCodes.map(v => <code key={v}>{v}</code>)}</div><button onClick={() => { setRecoveryCodes([]); setUnlocked(true); }}>I have saved these codes</button></div> : stage === "password" ? <>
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
            {qrData && <img src={qrData} alt="Google Authenticator enrollment QR code" width={220} height={220} style={{ display: "block", margin: "14px auto", borderRadius: 8, background: "white", padding: 8 }} />}
            <p><b>Setup key:</b></p>
            <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all", padding: 12 }}>{secret}</code>
            <p>Keep this key private. Enter the current 6-digit code below to finish setup.</p>
          </div> : <p className="muted">Open Google Authenticator and enter the current 6-digit Hunter code.</p>}
          <form onSubmit={login}>
            <input inputMode={stage === "recovery" ? "text" : "numeric"} autoComplete="one-time-code" maxLength={stage === "recovery" ? 39 : 6} value={code} onChange={e => setCode(stage === "recovery" ? e.target.value.toUpperCase().slice(0, 39) : e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder={stage === "recovery" ? "Recovery code" : "6-digit authenticator code"} required />
            <button disabled={busy || (stage !== "recovery" && code.length !== 6) || (stage === "recovery" && code.length < 8)}>{busy ? "Verifying…" : stage === "setup" ? "Enable 2FA" : "Verify and sign in"}</button>
          </form>
          {stage === "setup" && <p className="tiny">Google Authenticator-compatible TOTP · 30-second codes</p>}
          {stage === "totp" && <button className="lock" type="button" onClick={() => { setStage("recovery"); setCode(""); }}>Use a recovery code</button>}
          {stage === "totp" && <button className="lock" type="button" onClick={resetAuthenticator} disabled={busy}>Reset authenticator and show new setup key</button>}
          {stage === "recovery" && <button className="lock" type="button" onClick={() => { setStage("totp"); setCode(""); }}>Back to authenticator code</button>}
        </>}
        {error && <p className="error">{error}</p>}
        <p className="tiny">Your authenticator secret is encrypted at rest. Never share your setup key or verification codes.</p>
      </div>
    </main>
  );

  return (
    <main className={"shell" + (sidebarOpen ? "" : " sidebarClosed")}>
      <aside className={"sidebar" + (sidebarOpen ? " sidebarOpen" : "")}>
        <div className="brand"><div className="brandIcon">H<span>/</span></div><div><b>HUNTER</b><small>SECURITY INTELLIGENCE</small></div></div>
        <button className="newChat" onClick={() => newConversation()}>＋ <span>New conversation</span></button>
        <div className="sideLabel">WORKSPACE</div>
        <button className="memoryNav" onClick={() => openMemoryManager()} disabled={memoryBusy}>◈ <span>Memory Manager</span></button>
        <div className="sideLabel historyLabel">RECENT CONVERSATIONS</div>
        <div className="conversationList">{conversations.map(item => <div className={"conversationItem" + (conversationId === item.id ? " selected" : "")} key={item.id}><button onClick={() => openConversation(item.id)} title={item.title}>{item.title}</button><button className="deleteConversation" onClick={() => deleteConversation(item.id)} aria-label="Delete conversation">×</button></div>)}</div>
        <div className="sideItem active"><span className="dot"/> DeepSeek Assistant</div>
        <div className="sideBottom"><div className="online"><i/> Authenticated session</div><button className="lock" onClick={logout}>Lock workspace</button></div>
      </aside>
      <section className="main">
        <header className="topbar"><button className="historyToggle" type="button" onClick={() => setSidebarOpen(v => !v)} aria-label="Toggle chat history" aria-expanded={sidebarOpen}><span/><span/><span/></button><div><span className="statusDot"/> PRIVATE SESSION <span className="slash">/</span> DEEPSEEK</div><div className="topActions"><span className="model">CODESPACE · {accessMode === "always" ? "ALWAYS ALLOWED" : "ASK EACH TIME"}</span><button className="lock memoryTop" onClick={() => openMemoryManager()}>Memory</button><button className="lock" onClick={() => loadDevices().catch(e => setError(e.message))}>Trusted devices</button>{accessMode === "always" && <button className="lock" onClick={() => decideAccess("revoke")} disabled={accessBusy}>Revoke access</button>}</div></header>
        <div className="conversation">
          {messages.length === 0 && jobs.length === 0 ? <div className="welcome">
            <div className="orb">H<span>/</span></div>
            <h2>What are we hunting?</h2>
            <p className="muted intro">Paste a website, repository, or contract to begin.</p>
          </div> : <div className="messages">
            {messages.map((m,i) => <article className={m.role} key={i}>{m.role === "user" ? <div className="avatar userAvatar">YOU</div> : <AgentAvatar />}<div className="bubble"><div className="who">{m.role === "user" ? "YOU" : "HUNTER · DEEPSEEK"}</div><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.content}</p></div></article>)}
            <JobActivity jobs={jobs} stale={stale} />
            {busy && <article className="assistant thinking"><AgentAvatar /><div className="bubble"><div className="who">HUNTER · DEEPSEEK</div><p className="typing" role="status"><span className="typingLabel">{activity}</span><TypingDots /></p></div></article>}
            <div ref={endRef} />
          </div>}
        </div>
        <div className="composerWrap">
          {error && <div className="error">{error}</div>}
          <form className="composer" onSubmit={send}>
            <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement)?.requestSubmit(); } }} placeholder="Paste a URL or describe what to investigate…" rows={2}/>
            <div className="composeFoot"><span>Defensive research · Authorized testing only</span><button disabled={busy || !draft.trim()}>{busy ? "Working…" : "Send ↑"}</button></div>
          </form>
          <p className="disclaimer">AI output can be wrong. Verify findings and test only systems you own or are authorized to assess.</p>
        </div>
      </section>
      {showMemories && !memoryCollapsed && <div className="approvalBackdrop memoryBackdrop" role="presentation"><section className="approvalDialog memoryDialog" role="dialog" aria-modal="true" aria-labelledby="memoryTitle"><div className="memoryHeading"><div><p className="eyebrow">PERSONAL CONTEXT</p><h2 id="memoryTitle">Memory Manager</h2></div><button className="lock memoryCollapse" type="button" onClick={() => setMemoryCollapsed(true)} aria-label="Collapse memory manager">—</button></div><p className="muted">Hunter uses relevant saved context to make future conversations more consistent. Review or remove anything here.</p><label className="memoryToggle"><input type="checkbox" checked={memorySettings.enabled} onChange={e => changeMemorySettings({ enabled: e.target.checked }).catch(err => setError(err.message))}/> Enable memory retrieval</label><label className="memoryToggle"><input type="checkbox" checked={memorySettings.auto_save} onChange={e => changeMemorySettings({ auto_save: e.target.checked }).catch(err => setError(err.message))}/> Automatically save useful context</label><div className="memoryList">{memories.length === 0 ? <p className="muted">No saved memories yet.</p> : memories.map(m => <div className="memoryCard" key={m.id}><div className="memoryMeta"><span>{m.category.toUpperCase()}</span><label><input type="checkbox" checked={m.active} onChange={e => updateMemory(m.id, { active: e.target.checked }).catch(err => setError(err.message))}/> Active</label></div><textarea defaultValue={m.content} key={m.id + m.content} maxLength={1200} onBlur={e => { if (e.target.value.trim() !== m.content) updateMemory(m.id, { content: e.target.value }).catch(err => setError(err.message)); }}/><button className="deleteMemory" onClick={() => deleteMemory(m.id).catch(err => setError(err.message))}>Delete memory</button></div>)}</div><div className="memoryFooter"><button className="decline" onClick={() => { if (window.confirm("Delete every saved memory?")) deleteMemory().catch(err => setError(err.message)); }}>Delete all memories</button><button className="lock" onClick={() => setShowMemories(false)}>Close</button></div></section></div>}
      {showMemories && memoryCollapsed && <section className="memoryDock" aria-label="Collapsed Memory Manager"><span className="memoryDockIcon">◈</span><span>Memory Manager</span><button type="button" className="lock" onClick={() => setMemoryCollapsed(false)} aria-label="Expand memory manager">Expand ↑</button><button type="button" className="lock" onClick={() => setShowMemories(false)} aria-label="Close memory manager">×</button></section>}
      {showDevices && <div className="approvalBackdrop" role="presentation"><section className="approvalDialog" role="dialog" aria-modal="true"><p className="eyebrow">ACCOUNT SECURITY</p><h2>Trusted devices</h2><p className="muted">These devices can sign in with your workspace password without a new authenticator code until their 30-day trust expires.</p>{deviceList.length === 0 ? <p className="muted">No trusted devices.</p> : deviceList.map(d => <div className="deviceRow" key={d.id}><div><b>{d.label}</b><small>Last used {new Date(d.last_used_at).toLocaleString()}</small></div><button className="decline" onClick={() => revokeDevice(d.id).catch(e => setError(e.message))}>Revoke</button></div>)}<button className="lock" onClick={() => setShowDevices(false)}>Close</button></section></div>}
      {approval && <div className="approvalBackdrop" role="presentation"><section className="approvalDialog" role="dialog" aria-modal="true" aria-labelledby="approvalTitle"><p className="eyebrow">PRIVILEGED RESOURCE REQUEST</p><h2 id="approvalTitle">Allow Codespace access?</h2><p className="muted">Hunter is asking to use your Codespace to run this local audit. Public research does not need this permission.</p><div className="approvalTarget"><b>Target</b><span>targets/{approval.target}</span><b>Instruction</b><span>{approval.instruction}</span></div><div className="approvalButtons"><button onClick={() => decideAccess("allow-once")} disabled={accessBusy}>Allow once</button><button onClick={() => decideAccess("allow-always")} disabled={accessBusy}>Allow always</button><button className="decline" onClick={() => decideAccess("decline")} disabled={accessBusy}>Decline</button></div><p className="tiny">Allow once applies only to this job. Allow always persists until you revoke it.</p></section></div>}
    </main>
  );
}
