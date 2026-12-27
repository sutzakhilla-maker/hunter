import { NextRequest, NextResponse } from "next/server";
import { splitActivity } from "../../../lib/activity";
import { hasSession } from "../../../lib/auth";
import { memoryDb } from "../../../lib/memory";

export const runtime = "nodejs";

/** Status of the requested jobs, or of every unfinished job. Read-only. */
export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const ids = (req.nextUrl.searchParams.get("ids") || "").split(",").filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 10);
  const chat = req.nextUrl.searchParams.get("conversation") || "";
  const recent = /^[0-9a-f-]{36}$/i.test(chat);
  const filter = ids.length ? `id=in.(${ids.join(",")})` : recent ? `conversation_id=eq.${chat}` : "status=in.(awaiting_approval,queued,running,paused)";
  try {
    const rows = await memoryDb("hunter_jobs", "GET", `?${filter}&select=id,target_name,status,result,created_at&order=created_at.${recent ? "desc" : "asc"}&limit=10`);
    if (recent) rows.reverse();
    const jobs = rows.map((r: { id: string; target_name: string; status: string; result: string | null; created_at: string }) => {
      const { report, steps } = splitActivity(r.result);
      const stopped = r.status === "failed" || r.status === "rejected";
      const reason = stopped ? report.trim().split("\n").pop()?.slice(0, 200) : undefined;
      return { id: r.id, target: r.target_name, status: r.status, createdAt: r.created_at, steps: steps.slice(-20), reason, report: r.status === "done" ? report : undefined };
    });
    return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load job status." }, { status: 503 });
  }
}

/** Pause, resume, or stop a job. The worker applies pause/resume to its process group. */
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, action = "stop" } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  if (!["pause", "resume", "stop"].includes(action)) return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  try {
    const rows = await memoryDb("hunter_jobs", "GET", `?id=eq.${id}&select=id,status,result`);
    const job = rows[0];
    if (!job) return NextResponse.json({ error: "Job not found." }, { status: 404 });
    if (action === "pause" && job.status !== "running") return NextResponse.json({ error: "Only running jobs can be paused." }, { status: 409 });
    if (action === "resume" && job.status !== "paused") return NextResponse.json({ error: "Only paused jobs can be resumed." }, { status: 409 });
    if (action === "stop" && !["awaiting_approval", "queued", "running", "paused"].includes(job.status)) {
      return NextResponse.json({ error: "This job is already finished." }, { status: 409 });
    }
    const status = action === "pause" ? "paused" : action === "resume" ? "running" : "rejected";
    const result = action === "stop" ? "Stopped by you." : job.result;
    const changed = await memoryDb("hunter_jobs", "PATCH", `?id=eq.${id}&status=eq.${job.status}`, {
      status, result, ...(action === "stop" ? { access_grant_type: "none" } : {})
    });
    if (!changed.length) return NextResponse.json({ error: "Job state changed; refresh and try again." }, { status: 409 });
    try {
      const sessionStatus = action === "stop" ? "stopped" : status;
      await memoryDb("hunter_openhands_sessions", "PATCH", "?job_id=eq." + id, { status: sessionStatus });
    } catch { /* Non-OpenHands jobs have no session row. */ }
    return NextResponse.json({ id, status, paused: status === "paused", resumed: action === "resume", stopped: action === "stop" });
  } catch {
    return NextResponse.json({ error: "Could not update job control." }, { status: 503 });
  }
}
