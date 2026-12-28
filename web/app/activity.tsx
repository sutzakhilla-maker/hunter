"use client";

import { useCallback, useEffect, useState } from "react";
import { HunterGhost } from "./ghost";

export type Job = { id: string; target: string; status: string; createdAt: string; steps: string[]; reason?: string; report?: string };

const FINISHED = ["done", "failed", "rejected"];

/** Plain words for raw audit steps. The first match wins. */
const LABELS: [RegExp, string][] = [
  [/\bpaused\b/i, "Paused"],
  [/\bresum(e|ed|ing)\b/i, "Picking up where it stopped"],
  [/isolated .*workspace|docker workspace/i, "Setting up a safe workspace"],
  [/collecting the proposed/i, "Collecting the results"],
  [/\b(install\w*|rustup|apt-get|toolchain|download\w*|set ?up|dependenc\w*)\b/i, "Installing tools"],
  [/\b(tests?|testing|pytest|test-sbf|nextest)\b/i, "Running tests"],
  [/\b(build\w*|compil\w*|cargo check)\b/i, "Building the code"],
  [/\b(grep|rg|search\w*|find|locate)\b/i, "Searching the code"],
  [/\b(cat|sed -n|head|view\w*|read\w*|inspect\w*|examine\w*|review\w*)\b/i, "Reading the code"],
  [/\b(ls|tree|list\w*|explor\w*|structure)\b/i, "Looking through the project"],
  [/\b(git)\b/i, "Checking the code history"],
  [/\b(creat\w*|writ\w*|edit\w*|str_replace)\b/i, "Writing test files or notes"],
  [/\b(plan\w*|think\w*|task_tracker|todo)\b/i, "Planning the next step"],
  [/\b(wait\w*|sleep|tail|logs?|status|progress)\b/i, "Checking progress"],
];

function plain(step: string) {
  // The words before the command describe the step best, so try them first.
  const head = step.split(":")[0].slice(0, 120);
  const found = LABELS.find(([pattern]) => pattern.test(head)) || LABELS.find(([pattern]) => pattern.test(step));
  return found ? found[1] : "Working on it";
}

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
      else if (event.type === "ping") continue;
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

export function CopyButton({ text, label = "Copy message" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return <button type="button" className="copyMessage" aria-label={copied ? "Copied" : label} title={copied ? "Copied" : "Copy"}
    onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {copied ? <path d="M5 13l4 4L19 7" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h9a1 1 0 0 1 1 1v1" /></>}
    </svg>
  </button>;
}

function headline(job: Job) {
  if (job.status === "done") return "Audit complete.";
  if (job.status === "failed") return "Audit failed.";
  if (job.status === "rejected") return "Audit blocked.";
  if (job.status === "awaiting_approval") return "Waiting for your approval.";
  if (job.status === "queued") return "Queued. Waiting for the Codespace worker.";
  if (job.status === "paused") return "Paused. Type continue to resume.";
  const last = job.steps[job.steps.length - 1];
  return last ? plain(last) : "Starting the audit...";
}

/** One tappable line: what is happening now, how long, and the steps behind it. */
function Progress({ title, steps, since, live, simple }: { title: string; steps: string[]; since?: number; live: boolean; simple?: boolean }) {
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
    {steps.length > 0 && <CopyButton label="Copy steps" text={steps.join("\n")} />}
    <ol>{steps.map((step, i) => <li key={i}>{simple ? <details><summary>{plain(step)}</summary>{step}</details> : step}</li>)}</ol>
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
  const paused = status === "paused";
  const icon = { minWidth: 44, minHeight: 44 };
  return <div className="jobControls" style={{ margin: 0, flexShrink: 0 }}>
    {(paused || status === "running") && <button type="button" className="stopJob" style={icon} onClick={() => act(paused ? "resume" : "pause")} disabled={busy} aria-label={paused ? "Resume" : "Pause"}>{busy ? "…" : paused ? "▶" : "❚❚"}</button>}
    <button type="button" className="stopJob" style={icon} onClick={() => act("stop")} disabled={busy} aria-label="Stop">■</button>
    {error && <span className="activityNote">{error}</span>}
  </div>;
}

/** Shown while a chat reply is being written. */
export function Thinking({ text, startedAt }: { text: string; startedAt?: number }) {
  const [since] = useState(() => startedAt || Date.now());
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
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>{(working || steps.length > 0) && <Progress title={finished ? "Worked on targets/" + job.target : headline(job)} steps={steps} since={createdAt ? Date.parse(createdAt) : undefined} live={working && job.status !== "paused"} simple />}</div>
          {!finished && <JobControls id={job.id} status={job.status} />}
        </div>
        {working ? <div className="bubble typingOnly"><TypingDots /></div> : <div className="bubble">
          <div className="who">HUNTER · targets/{job.target}</div>
          <p className={"activityNow " + job.status}>{headline(job)}</p>
          {job.reason && <p className="activityNote">{job.reason}</p>}
          {job.report && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{job.report}</p>}
          {finished && <p><a href={"/api/evidence?job=" + encodeURIComponent(job.id)} target="_blank" rel="noopener noreferrer">View execution evidence</a></p>}
          <CopyButton label="Copy report" text={["targets/" + job.target, headline(job), job.reason, job.report].filter(Boolean).join("\n\n")} />
        </div>}
        {stale && !finished && <p className="activityNote">Can't reach job status right now. Retrying.</p>}
      </div>
    </article>;
  })}</>;
}
