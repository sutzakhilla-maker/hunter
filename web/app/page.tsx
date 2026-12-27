"use client";

import { FormEvent, Fragment, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { AgentAvatar, JobActivity, Thinking, readReply, useJobs } from "./activity";
import { HunterGhost } from "./ghost";
import "./chat.css";
import "./ghost.css";
import "./mobile.css";
import "./bubbles.css";

type Message = { role: "user" | "assistant"; content: string; at?: number };
type AuthStage = "password" | "setup" | "totp" | "recovery";
type ApprovalRequest = { id: string; target: string; instruction: string };
type Conversation = { id: string; title: string; created_at: string; updated_at: string };
type Memory = { id: string; content: string; category: string; importance: number; active: boolean };

function renderMessage(content: string) {
  const parts = content.split(/(https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|\*\*[^*]+\*\*|(?<!\*)\*[^*\n]+\*(?!\*))/g);
  return parts.map((part, index) => {
    if (/^(https?:\/\/|www\.)/i.test(part)) {
      const href = part.startsWith("www.") ? "https://" + part : part;
      return <a className="hubLink" href={href} target="_blank" rel="noopener noreferrer" key={index}>{part}</a>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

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
  const [showProfile, setShowProfile] = useState(false);
  const [profileName, setProfileName] = useState("YOU");
  const [profileImage, setProfileImage] = useState("");
  const [profileDraftName, setProfileDraftName] = useState("YOU");
  const [profileDraftImage, setProfileDraftImage] = useState("");
  const [profileDraftFile, setProfileDraftFile] = useState<File | null>(null);
  const [profileRemoveAvatar, setProfileRemoveAvatar] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [jobControlBusy, setJobControlBusy] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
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
  const [recoveryRunId, setRecoveryRunId] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [recoveryPaused, setRecoveryPaused] = useState(false);
  const recoveryPausedRef = useRef(false);
  recoveryPausedRef.current = recoveryPaused;
  const { jobs, track, stale } = useJobs(unlocked, conversationId);
  const openChat = useRef<string | null>(null);
  openChat.current = conversationId;
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const lastJob = jobs[jobs.length - 1];
  const controllableJob = [...jobs].reverse().find(job => job.status === "running" || job.status === "paused");
  // Each job sits under the reply that queued it.
  const jobSlots = jobs.map(job => {
    const i = messages.findIndex(m => m.role === "assistant" && (m.at ?? 0) >= Date.parse(job.createdAt));
    return i < 0 ? messages.length - 1 : i;
  });
  const closeDrawerOnPhone = () => { if (window.matchMedia("(max-width: 700px)").matches) setSidebarOpen(false); };

  // Load the private workspace profile from Supabase after authentication.
  useEffect(() => {
    if (!unlocked) return;
    fetch("/api/profile", { cache: "no-store" }).then(async r => {
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Could not load profile.");
      setProfileName(data.name || "YOU");
      setProfileImage(data.image || "");
    }).catch(e => setError(e instanceof Error ? e.message : "Could not load profile."));
  }, [unlocked]);

  // Phones start with the history drawer closed so it does not cover the chat.
  useEffect(() => { closeDrawerOnPhone(); }, []);

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, activity, lastJob?.status, lastJob?.steps.length]);

  useEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    field.style.height = "0px";
    const height = Math.min(field.scrollHeight, 220);
    field.style.height = height + "px";
    setComposerExpanded(height > 34);
  }, [draft]);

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
    let cancelled = false;
    const recover = async () => {
      const runId = localStorage.getItem("hunter-pending-chat-run");
      if (!runId) return;
      setRecoveryRunId(runId); setRecovering(true); setRecoveryPaused(false);
      setBusy(true); setActivity("Recovering your previous chat...");
      let retried = false;
      try {
        for (let attempt = 0; attempt < 100 && !cancelled; attempt++) {
          while (recoveryPausedRef.current && !cancelled) await new Promise(resolve => setTimeout(resolve, 250));
          const res = await fetch("/api/chat-runs?id=" + runId, { cache: "no-store" }).catch(() => null);
          if (res?.ok) {
            const saved = await res.json();
            if (saved.status === "completed" && saved.conversation_id) {
              const chat = await fetch("/api/conversations", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: saved.conversation_id })
              });
              const data = await chat.json();
              if (chat.ok && !cancelled) {
                setConversationId(saved.conversation_id);
                setMessages((data.messages || []).map((m: any) => ({ role: m.role, content: m.content, at: Date.parse(m.created_at) })));
                refreshConversations();
                localStorage.removeItem("hunter-pending-chat-run");
                setRecoveryRunId(null);
                return;
              }
            }
            const stale = Date.now() - Date.parse(saved.updated_at || "") > 150000;
            if (!retried && (saved.status === "interrupted" || saved.status === "failed" || (saved.status === "running" && stale))) {
              while (recoveryPausedRef.current && !cancelled) await new Promise(resolve => setTimeout(resolve, 250));
              if (cancelled) break;
              retried = true;
              setActivity("Resuming the saved request from its checkpoint...");
              const retry = await fetch("/api/chat", {
                method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
                body: JSON.stringify({ conversationId: saved.conversation_id || null, runId, messages: saved.messages_json || [{ role: "user", content: saved.user_message }] })
              });
              try { await readReply(retry, setActivity); } catch { /* Poll the persistent run record below. */ }
            }
          }
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        if (!cancelled) setError("The previous request is saved in Hunter, but still needs recovery. Its prompt has not been discarded.");
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not recover the previous chat.");
      } finally {
        if (!cancelled) { setBusy(false); setActivity(""); setRecovering(false); }
      }
    };
    recover();
    return () => { cancelled = true; };
  }, [unlocked]);

  function openProfileEditor() {
    setProfileDraftName(profileName);
    setProfileDraftImage(profileImage);
    setProfileDraftFile(null);
    setProfileRemoveAvatar(false);
    setShowProfile(true);
  }
  async function chooseProfileImage(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Choose an image file."); return; }
    if (file.size > 8 * 1024 * 1024) { setError("Choose an image smaller than 8 MB."); return; }
    try {
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read image."));
        reader.onerror = () => reject(new Error("Could not read image."));
        reader.readAsDataURL(file);
      });
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image(); element.onload = () => resolve(element); element.onerror = () => reject(new Error("That image could not be opened.")); element.src = source;
      });
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 320 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image processing is unavailable.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not prepare image.")), "image/jpeg", 0.82));
      setProfileDraftFile(new File([blob], "profile.jpg", { type: "image/jpeg" }));
      setProfileRemoveAvatar(false);
      setProfileDraftImage(URL.createObjectURL(blob));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not process that image."); }
  }
  async function saveChatProfile() {
    setProfileSaving(true); setError("");
    try {
      const form = new FormData();
      form.set("name", profileDraftName.trim().slice(0, 32) || "YOU");
      if (profileDraftFile) form.set("avatar", profileDraftFile);
      if (profileRemoveAvatar) form.set("removeAvatar", "true");
      const res = await fetch("/api/profile", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save profile.");
      setProfileName(data.name || "YOU");
      setProfileImage(data.image || "");
      setProfileDraftFile(null); setProfileRemoveAvatar(false);
      setShowProfile(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save profile."); }
    finally { setProfileSaving(false); }
  }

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
      setConversationId(data.conversation.id); setMessages([]); setDraft(""); closeDrawerOnPhone(); await refreshConversations();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create conversation."); }
  }
  async function openConversation(id: string) {
    setError("");
    try {
      const res = await fetch("/api/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not open conversation.");
      closeDrawerOnPhone(); setConversationId(id); setMessages((data.messages || []).map((m: Message & { created_at: string }) => ({ role: m.role, content: m.content, at: Date.parse(m.created_at) })));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not open conversation."); }
  }
  async function openMemoryManager() {
    setMemoryBusy(true); setError("");
    try {
      const res = await fetch("/api/memories", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load memory.");
      setMemories(data.memories || []); setMemorySettings(data.settings || { enabled: true, auto_save: true }); setMemoryCollapsed(false); setShowMemories(true); closeDrawerOnPhone();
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
  async function toggleLatestJob() {
    if (!controllableJob) return;
    setJobControlBusy(true); setError("");
    try {
      const action = controllableJob.status === "paused" ? "resume" : "pause";
      const res = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: controllableJob.id, action }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update the running task.");
      window.dispatchEvent(new CustomEvent("hunter-job-refresh"));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update the running task."); }
    finally { setJobControlBusy(false); }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const next = [...messages, { role: "user" as const, content: text }];
    const startedIn = conversationId;
    const isCommand = text.startsWith("/");
    const runId = isCommand ? null : crypto.randomUUID();
    const requestBody = isCommand
      ? { text, conversationId }
      : { conversationId, runId, messages: next.slice(-20).map(m => ({ ...m, content: m.content.slice(0, 20000) })) };
    if (runId) { localStorage.setItem("hunter-pending-chat-run", runId); setRecoveryRunId(runId); setRecoveryPaused(false); }
    setMessages(next); setDraft(""); setBusy(true); setError("");
    try {
      setActivity(isCommand ? "Running the command..." : "Sending...");
      let data: any;
      try {
        const res = await fetch(isCommand ? "/api/command" : "/api/chat", {
          method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
          body: JSON.stringify(requestBody)
        });
        data = await readReply(res, setActivity);
      } catch (initialError) {
        if (!runId) throw initialError;
        setRecovering(true); setActivity("Connection interrupted. Recovering the saved request...");
        let retried = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          while (recoveryPausedRef.current) await new Promise(resolve => setTimeout(resolve, 250));
          const statusRes = await fetch("/api/chat-runs?id=" + runId, { cache: "no-store" }).catch(() => null);
          if (statusRes?.ok) {
            const saved = await statusRes.json();
            if (saved.status === "completed" && typeof saved.assistant_reply === "string") {
              data = { reply: saved.assistant_reply, conversationId: saved.conversation_id };
              break;
            }
            const stale = Date.now() - Date.parse(saved.updated_at || "") > 150000;
            if (!retried && (saved.status === "interrupted" || saved.status === "failed" || (saved.status === "running" && stale))) {
              while (recoveryPausedRef.current) await new Promise(resolve => setTimeout(resolve, 250));
              retried = true;
              setActivity("Resuming from the last saved checkpoint...");
              try {
                const retry = await fetch("/api/chat", {
                  method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
                  body: JSON.stringify({ conversationId: saved.conversation_id || startedIn, runId, messages: saved.messages_json || requestBody.messages })
                });
                data = await readReply(retry, setActivity);
                break;
              } catch { /* Check the durable run record again; the worker may still be finishing. */ }
            }
          }
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
        if (!data) throw new Error("Hunter saved this request, but it has not finished yet. Reopen this chat to recover it.");
      }
      if (runId) { localStorage.removeItem("hunter-pending-chat-run"); setRecoveryRunId(null); }
      // If you moved to another chat while waiting, leave that chat alone.
      if (openChat.current !== startedIn) { refreshConversations(); return; }
      setMessages([...next, { role: "assistant", content: data.reply, at: Date.now() }]);
      if (typeof data.conversationId === "string") setConversationId(data.conversationId);
      if (!isCommand) refreshConversations();
      if (typeof data.job?.id === "string") track(data.job.id);
      if (data.approvalRequest && typeof data.approvalRequest.id === "string") setApproval(data.approvalRequest as ApprovalRequest);
    } catch (err) {
      if (openChat.current !== startedIn) return;
      setError(err instanceof Error ? err.message : "Something went wrong");
      setMessages(next);
    } finally { setBusy(false); setActivity(""); setRecovering(false); }
  }

  if (!unlocked) return (
    <main className="gate">
      <div className="gateCard">
        <div className="gateGhost" aria-hidden="true"><img className="gateGhostShadow" src="/hunter-ui-assets/agent/hunter-shadow.png" alt="" /><HunterGhost /></div>
        <p className="eyebrow">PRIVATE SECURITY WORKSPACE</p>
        <h1>HUNTER<span className="blue">.</span></h1>
        {recoveryCodes.length > 0 ? <div className="muted"><h3>Save your recovery codes</h3><p>Each code works once if you lose access to Google Authenticator. Store them somewhere private. They will not be shown again.</p><div className="recoveryGrid">{recoveryCodes.map(v => <code key={v}>{v}</code>)}</div><button onClick={() => { setRecoveryCodes([]); setUnlocked(true); }}>I have saved these codes</button></div> : stage === "password" ? <>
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
          {stage === "recovery" && <button className="lock" type="button" onClick={() => { setStage("totp"); setCode(""); }}>Back to authenticator code</button>}
        </>}
        {error && <p className="error">{error}</p>}
      </div>
    </main>
  );

  return (
    <main className={"shell" + (sidebarOpen ? "" : " sidebarClosed")}>
      <aside className={"sidebar" + (sidebarOpen ? " sidebarOpen" : "")}>
        <div className="brand"><div className="brandIcon"><HunterGhost /></div><div><b>HUNTER</b><small>SECURITY INTELLIGENCE</small></div></div>
        <button className="drawerClose" type="button" onClick={() => setSidebarOpen(false)} aria-label="Close menu">×</button>
        <button className="newChat" onClick={() => newConversation()}>＋ <span>New conversation</span></button>
        <div className="sideLabel">WORKSPACE</div>
        <button className="memoryNav" onClick={() => openMemoryManager()} disabled={memoryBusy}>◈ <span>Memory Manager</span></button>
        <div className="sideLabel historyLabel">RECENT CONVERSATIONS</div>
        <div className="conversationList">{conversations.map(item => <div className={"conversationItem" + (conversationId === item.id ? " selected" : "")} key={item.id}><button onClick={() => openConversation(item.id)} title={item.title}>{item.title}</button><button className="deleteConversation" onClick={() => deleteConversation(item.id)} aria-label="Delete conversation">×</button></div>)}</div>
        <div className="sideBottom"><div className="online"><i/> Authenticated session</div><button className="lock" onClick={logout}>Lock workspace</button></div>
      </aside>
      {sidebarOpen && <button className="drawerScrim" type="button" onClick={() => setSidebarOpen(false)} aria-label="Close menu" />}
      <section className="main">
        <header className="topbar"><button className="historyToggle" type="button" onClick={() => setSidebarOpen(v => !v)} aria-label="Toggle chat history" aria-expanded={sidebarOpen}><span/><span/><span/></button><div><span className="statusDot"/> PRIVATE SESSION</div><div className="topActions"><button className="lock profileTop settingsTop" onClick={openProfileEditor} aria-label="Open profile and settings">Profile &amp; Settings</button></div></header>
        <div className="conversation">
          {recovering && recoveryRunId && <div className="recoveryControl"><button type="button" className="lock" onClick={() => setRecoveryPaused(value => !value)}>{recoveryPaused ? "Resume recovery" : "Pause recovery"}</button><span className="activityNote">{recoveryPaused ? "Automatic recovery is paused. Your saved request is kept." : "Automatic recovery is checking the saved request. Pause it if you want to chat first."}</span></div>}
          {messages.length === 0 && jobs.length === 0 ? <div className="welcome">
            <div className="orb"><HunterGhost /></div>
            <h2>What are we hunting?</h2>
            <p className="muted intro">Paste a website, repository, or contract to begin.</p>
          </div> : <div className="messages">

            {messages.map((m,i) => <Fragment key={i}><article className={m.role}>{m.role === "user" ? <div className="avatar userAvatar" aria-label={profileName}>{profileImage ? <img src={profileImage} alt="" /> : profileName.slice(0, 2).toUpperCase()}</div> : <AgentAvatar />}<div className="bubble"><div className="who">{m.role === "user" ? profileName.toUpperCase() : "HUNTER"}</div><p className="messageText">{renderMessage(m.content)}</p></div></article><JobActivity jobs={jobs.filter((_, n) => jobSlots[n] === i)} stale={stale} /></Fragment>)}
            {messages.length === 0 && <JobActivity jobs={jobs} stale={stale} />}
            {busy && <Thinking text={activity} />}
            <div ref={endRef} />
          </div>}
        </div>
        <div className="composerWrap">
          {error && <div className="error">{error}</div>}
          <form className={"composer" + (composerExpanded ? " expanded" : "")} onSubmit={send}>
            <textarea ref={composerRef} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement)?.requestSubmit(); } }} placeholder="Message Hunter…" rows={1}/>
            <div className="composeActions">{controllableJob && <button type="button" className="runControl" onClick={toggleLatestJob} disabled={jobControlBusy} aria-label={controllableJob.status === "paused" ? "Continue task" : "Pause task"}>{jobControlBusy ? "…" : controllableJob.status === "paused" ? "▷ Continue" : "Ⅱ Pause"}</button>}<button type="submit" className="sendButton" disabled={busy || !draft.trim()} aria-label="Send message">{busy ? "Sending…" : "Send ↑"}</button></div>
          </form>
        </div>
      </section>
      {showMemories && !memoryCollapsed && <div className="approvalBackdrop memoryBackdrop" role="presentation" onClick={() => setMemoryCollapsed(true)}><section className="approvalDialog memoryDialog" role="dialog" aria-modal="false" aria-labelledby="memoryTitle" onClick={e => e.stopPropagation()}><div className="memoryHeading"><div><p className="eyebrow">PERSONAL CONTEXT</p><h2 id="memoryTitle">Memory Manager</h2></div><div className="memoryHeadingActions"><button className="memoryCollapseButton" type="button" onClick={() => openMemoryManager()} disabled={memoryBusy}>{memoryBusy ? "Refreshing…" : "Refresh"}</button><button className="memoryCollapseButton" type="button" onClick={() => setMemoryCollapsed(true)}>Minimize −</button></div></div><p className="muted">Hunter uses relevant saved context to make future conversations more consistent. Review or remove anything here.</p><label className="memoryToggle"><input type="checkbox" checked={memorySettings.enabled} onChange={e => changeMemorySettings({ enabled: e.target.checked }).catch(err => setError(err.message))}/> Enable memory retrieval</label><label className="memoryToggle"><input type="checkbox" checked={memorySettings.auto_save} onChange={e => changeMemorySettings({ auto_save: e.target.checked }).catch(err => setError(err.message))}/> Automatically save useful context</label><div className="memoryList">{memories.length === 0 ? <p className="muted">No saved memories yet.</p> : memories.map(m => <div className="memoryCard" key={m.id}><div className="memoryMeta"><span>{m.category.toUpperCase()}</span><label><input type="checkbox" checked={m.active} onChange={e => updateMemory(m.id, { active: e.target.checked }).catch(err => setError(err.message))}/> Active</label></div><textarea data-memory-id={m.id} defaultValue={m.content} key={m.id + m.content} maxLength={1200} onBlur={e => { if (e.target.value.trim() !== m.content) updateMemory(m.id, { content: e.target.value }).catch(err => setError(err.message)); }}/><div className="memoryCardActions"><button className="saveMemory" onClick={() => { const field = document.querySelector<HTMLTextAreaElement>(`[data-memory-id="${m.id}"]`); if (field) updateMemory(m.id, { content: field.value }).catch(err => setError(err.message)); }}>Save</button><button className="deleteMemory" onClick={() => deleteMemory(m.id).catch(err => setError(err.message))}>Delete memory</button></div></div>)}</div><div className="memoryFooter"><button className="decline" onClick={() => { if (window.confirm("Delete every saved memory?")) deleteMemory().catch(err => setError(err.message)); }}>Delete all memories</button><button className="lock" onClick={() => setShowMemories(false)}>Close</button></div></section></div>}
      {showMemories && memoryCollapsed && <section className="memoryDock" aria-label="Collapsed Memory Manager"><span className="memoryDockIcon">◈</span><span>Memory Manager</span><button type="button" className="lock" onClick={() => setMemoryCollapsed(false)} aria-label="Expand memory manager">Expand ↑</button><button type="button" className="lock" onClick={() => setShowMemories(false)} aria-label="Close memory manager">×</button></section>}
      {showProfile && <div className="approvalBackdrop profileBackdrop" role="presentation" onClick={() => setShowProfile(false)}><section className="approvalDialog profileDialog" role="dialog" aria-modal="true" aria-labelledby="profileTitle" onClick={e => e.stopPropagation()}><p className="eyebrow">CHAT IDENTITY</p><h2 id="profileTitle">Your chat profile</h2><p className="muted">This name and photo appear only beside your messages in chats. They are stored in the private Hunter Supabase workspace and are not shown on public pages.</p><div className="profilePreview"><div className="avatar userAvatar">{profileDraftImage ? <img src={profileDraftImage} alt="" /> : (profileDraftName.trim() || "YOU").slice(0, 2).toUpperCase()}</div><span>{profileDraftName.trim() || "YOU"}</span></div><label className="profileField">Display name<input value={profileDraftName} maxLength={32} onChange={e => setProfileDraftName(e.target.value)} placeholder="Your name" /></label><label className="profileField">Upload profile photo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => chooseProfileImage(e.target.files?.[0])} /><small>JPG, PNG or WebP. Your photo is private to this workspace.</small></label><div className="profileActions"><button className="lock" type="button" onClick={() => { setProfileDraftImage(""); setProfileDraftFile(null); setProfileRemoveAvatar(true); }}>Remove photo</button><button className="lock" type="button" onClick={() => setShowProfile(false)}>Cancel</button><button type="button" onClick={saveChatProfile} disabled={profileSaving}>{profileSaving ? "Saving…" : "Save profile"}</button></div><div className="settingsSections"><h3>Workspace settings</h3><button className="settingsRow" type="button" onClick={() => { setShowProfile(false); openMemoryManager(); }}><strong>Memory Manager</strong><span>Review and control saved context</span></button><button className="settingsRow" type="button" onClick={() => { setShowProfile(false); loadDevices().catch(e => setError(e.message)); }}><strong>Trusted devices</strong><span>Review and revoke trusted sign-ins</span></button><div className="settingsRow accessSetting"><div><strong>Codespace access</strong><span>{accessMode === "always" ? "Always allowed" : "Ask each time"}</span></div>{accessMode === "always" ? <button className="decline" type="button" onClick={() => decideAccess("revoke")} disabled={accessBusy}>{accessBusy ? "Updating…" : "Revoke access"}</button> : <span className="settingStatus">Protected</span>}</div></div></section></div>}
      {showDevices && <div className="approvalBackdrop" role="presentation"><section className="approvalDialog" role="dialog" aria-modal="true"><p className="eyebrow">ACCOUNT SECURITY</p><h2>Trusted devices</h2><p className="muted">These devices can sign in with your workspace password without a new authenticator code until their 30-day trust expires.</p>{deviceList.length === 0 ? <p className="muted">No trusted devices.</p> : deviceList.map(d => <div className="deviceRow" key={d.id}><div><b>{d.label}</b><small>Last used {new Date(d.last_used_at).toLocaleString()}</small></div><button className="decline" onClick={() => revokeDevice(d.id).catch(e => setError(e.message))}>Revoke</button></div>)}<button className="lock" onClick={() => setShowDevices(false)}>Close</button></section></div>}
      {approval && <div className="approvalBackdrop" role="presentation"><section className="approvalDialog" role="dialog" aria-modal="true" aria-labelledby="approvalTitle"><p className="eyebrow">PRIVILEGED RESOURCE REQUEST</p><h2 id="approvalTitle">Allow Codespace access?</h2><p className="muted">Hunter is asking to use your Codespace to run this local audit. Public research does not need this permission.</p><div className="approvalTarget"><b>Target</b><span>targets/{approval.target}</span><b>Instruction</b><span>{approval.instruction}</span></div><div className="approvalButtons"><button onClick={() => decideAccess("allow-once")} disabled={accessBusy}>Allow once</button>{!/^(PREPARE|REPAIR|TRAIN) /.test(approval.instruction) && <button onClick={() => decideAccess("allow-always")} disabled={accessBusy}>Allow always</button>}<button className="decline" onClick={() => decideAccess("decline")} disabled={accessBusy}>Decline</button></div><p className="tiny">Allow once applies only to this job. Allow always persists until you revoke it.</p></section></div>}
    </main>
  );
}
