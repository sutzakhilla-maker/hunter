"use client";

import { useCallback, useEffect, useState } from "react";

export type Job = { id: string; target: string; status: string; steps: string[]; reason?: string };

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

/** Follows real job status from the audit queue. */
export function useJobs(unlocked: boolean) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [stale, setStale] = useState(false);
  const track = useCallback((id: string) => setIds(old => old.includes(id) ? old : [...old, id].slice(-10)), []);

  useEffect(() => {
    if (!unlocked) { setJobs([]); setIds([]); setStale(false); return; }
    fetch("/api/jobs", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
      .then(d => d?.jobs?.forEach((job: Job) => track(job.id))).catch(() => {});
  }, [unlocked, track]);

  useEffect(() => {
    if (!unlocked || !ids.length) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = true;
      try {
        const res = await fetch("/api/jobs?ids=" + ids.join(","), { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (stopped) return;
        setJobs(data.jobs);
        setStale(false);
        again = data.jobs.some((job: Job) => !FINISHED.includes(job.status));
      } catch {
        if (!stopped) setStale(true);
      }
      if (!stopped && again) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [unlocked, ids]);

  return { jobs, track, stale };
}

export function AgentAvatar() {
  return <div className="avatar agentAvatar"><img className="agentShadow" src="/hunter-ui-assets/agent/hunter-shadow.png" alt="" /><img className="agentBody" src="/hunter-ui-assets/agent/hunter-body.png" alt="" /></div>;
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
  return job.steps[job.steps.length - 1] || "Starting the audit...";
}

export function JobActivity({ jobs, stale }: { jobs: Job[]; stale: boolean }) {
  return <>{jobs.map(job => {
    const running = job.status === "running";
    const finished = FINISHED.includes(job.status);
    const past = (running ? job.steps.slice(0, -1) : job.steps).filter((step, i, all) => step !== all[i - 1]).slice(-4);
    return <article className={running ? "assistant thinking" : "assistant"} key={job.id}>
      <AgentAvatar />
      <div className="bubble">
        <div className="who">HUNTER · targets/{job.target}</div>
        {past.length > 0 && <ul className="activityLog">{past.map((step, i) => <li key={i}>{step}</li>)}</ul>}
        <p className={"activityNow " + job.status} role="status">{headline(job)}{running && <TypingDots />}</p>
        {job.reason && <p className="activityNote">{job.reason}</p>}
        {job.status === "done" && <p className="activityNote">Send /report {job.id.slice(0, 8)} to see the results.</p>}
        {stale && !finished && <p className="activityNote">Can’t reach job status right now. Retrying.</p>}
      </div>
    </article>;
  })}</>;
}
