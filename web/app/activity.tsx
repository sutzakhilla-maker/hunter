"use client";

import { useCallback, useEffect, useState } from "react";
import { HunterGhost } from "./ghost";

export type Job = { id: string; target: string; status: string; createdAt: string; steps: string[]; reason?: string; report?: string };

const FINISHED = ["done", "failed", "rejected"];

/** Reads either a normal JSON reply or the chat route's NDJSON activity stream. */
export async function readReply(res: Response, onActivity: (text: string) => void): Promise<any> {
  if (!res.headers.get("content-type")?.includes("application/x-ndjson") || !res.body) {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.type === "activity") onActivity(event.text);
      else if (event.type === "done") return event.data;
      else throw new Error(event.error || "Request failed");
    }
    if (done) throw new Error("The connection dropped before Hunter finished.");
  }
}

/** Follows the jobs that belong to the open conversation only. */
export function useJobs(unlocked: boolean, conversationId: string | null) {
  const [loaded, setLoaded] = useState<{ chat: string; jobs: Job[] }>({ chat: "", jobs: [] });
  const [tick, setTick] = useState(0);
  const [stale, setStale] = useState(false);
  const track = useCallback((_id?: string) => setTick(n => n + 1), []);

  useEffect(() => {
    setStale(false);
    if (!unlocked || !conversationId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = true;
      try {
        const res = await fetch("/api/jobs?conversation=" + conversationId, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (stopped) return;
        setLoaded({ chat: conversationId, jobs: data.jobs });
        setStale(false);
        again = data.jobs.some((job: Job) => !FINISHED.includes(job.status));
      } catch {
        if (!stopped) setStale(true);
      }
      if (!stopped && again) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [unlocked, conversationId, tick]);

  const jobs = unlocked && loaded.chat === conversationId ? loaded.jobs : [];
  return { jobs, track, stale };
}

export function AgentAvatar() {
  return <div className="avatar agentAvatar"><img className="agentShadow" src="/hunter-ui-assets/agent/hunter-shadow.png" alt="" /><HunterGhost /></div>;
}

export function TypingDots() {
  return <span className="typingAsset" aria-hidden="true"><i/><i/><i/></span>;
}

function headline(job: Job) {
  if (job.status === "done") return "Audit complete.";
  if (job.status === "failed") return "Audit failed.";
  if (job.status === "rejected") return "Audit blocked.";
  if (job.status === "awaiting_approval") return "Waiting for your approval.";
  if (job.status === "queued") return "Queued. Waiting for the Codespace worker.";
  if (job.status === "paused") return "Paused. Execution and its child terminals are suspended.";
  return job.steps[job.steps.length - 1] || "Starting the audit...";
}

/** One tappable line: what is happening now, how long, and the steps behind it. */
function Progress({ title, steps, since, live }: { title: string; steps: string[]; since?: number; live: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const secs = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  const time = secs < 60 ? secs + "s" : Math.floor(secs / 60) + "m " + (secs % 60) + "s";
  return <details className="progress">
    <summary>
      {live ? <span className="liveDots" aria-hidden="true"><i/><i/><i/></span> : <span aria-hidden="true">◷</span>}
      <span className="progressTitle" role="status">{title}</span>
      {live && since ? <span className="progressTime">{time}</span> : null}
      <span className="chevron" aria-hidden="true">›</span>
    </summary>
    <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
  </details>;
}

function JobControls({ id, status }: { id: string; status: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: "pause" | "resume" | "stop") {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Control request failed.");
      window.dispatchEvent(new CustomEvent("hunter-job-refresh"));
    } catch (e) { setError(e instanceof Error ? e.message : "Control request failed."); }
    finally { setBusy(false); }
  }
  return <div className="jobControls">
    {status === "paused"
      ? <button type="button" className="stopJob" onClick={() => act("resume")} disabled={busy}>{busy ? "Resuming..." : "▶ Resume"}</button>
      : <button type="button" className="stopJob" onClick={() => act("pause")} disabled={busy || status !== "running"}>{busy ? "Pausing..." : "Ⅱ Pause"}</button>}
    <button type="button" className="stopJob" onClick={() => act("stop")} disabled={busy}>■ Stop</button>
    {error && <span className="activityNote">{error}</span>}
  </div>;
}

/** Shown while a chat reply is being written. */
export function Thinking({ text }: { text: string }) {
  const [since] = useState(() => Date.now());
  const [steps, setSteps] = useState<string[]>([]);
  useEffect(() => {
    if (text) setSteps(old => old[old.length - 1] === text ? old : [...old, text]);
  }, [text]);
  return <article className="assistant thinking">
    <AgentAvatar />
    <div className="turn">
      <Progress title={text || "Thinking..."} steps={steps} since={since} live />
      <div className="bubble typingOnly"><TypingDots /></div>
    </div>
  </article>;
}

export function JobActivity({ jobs, stale }: { jobs: Job[]; stale: boolean }) {
  return <>{jobs.map(job => {
    const running = job.status === "running";
    const finished = FINISHED.includes(job.status);
    const working = running || job.status === "queued" || job.status === "paused";
    const steps = job.steps.filter((step, i, all) => step !== all[i - 1]);
    const createdAt = (job as Job & { createdAt?: string }).createdAt;
    return <article className={running ? "assistant thinking" : "assistant"} key={job.id}>
      <AgentAvatar />
      <div className="turn">
        {(working || steps.length > 0) && <Progress title={finished ? "Worked on targets/" + job.target : headline(job)} steps={steps} since={createdAt ? Date.parse(createdAt) : undefined} live={working} />}
        {working ? <div className="bubble typingOnly"><TypingDots /></div> : <div className="bubble">
          <div className="who">HUNTER · targets/{job.target}</div>
          <p className={"activityNow " + job.status}>{headline(job)}</p>
          {job.reason && <p className="activityNote">{job.reason}</p>}
          {job.report && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{job.report}</p>}
        </div>}
        {!finished && <JobControls id={job.id} status={job.status} />}
        {stale && !finished && <p className="activityNote">Can't reach job status right now. Retrying.</p>}
      </div>
    </article>;
  })}</>;
}
