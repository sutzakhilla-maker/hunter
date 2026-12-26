import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../../lib/auth";
import { memoryDb } from "../../../../lib/memory";

export const runtime = "nodejs";
export const maxDuration = 150;

export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const id = req.nextUrl.searchParams.get("job_id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job ID." }, { status: 400 });
  try {
    const rows = await memoryDb("hunter_openhands_sessions", "GET", `?job_id=eq.${id}&select=job_id,conversation_id,status,events,terminal_response,terminal_response_id,updated_at`);
    if (!rows.length) return NextResponse.json({ error: "No live OpenHands session for this job." }, { status: 404 });
    return NextResponse.json(rows[0], { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Could not read OpenHands session." }, { status: 503 }); }
}

export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const id = body.job_id;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job ID." }, { status: 400 });
  try {
    const rows = await memoryDb("hunter_openhands_sessions", "GET", `?job_id=eq.${id}&select=job_id,status,terminal_response,terminal_response_id`);
    if (!rows.length) return NextResponse.json({ error: "No live OpenHands session." }, { status: 404 });
    const session = rows[0];
    if (body.action === "pause" || body.action === "resume" || body.action === "stop") {
      if (body.action === "pause" && session.status !== "running") return NextResponse.json({ error: "Session is not running." }, { status: 409 });
      if (body.action === "resume" && session.status !== "paused") return NextResponse.json({ error: "Session is not paused." }, { status: 409 });
      const status = body.action === "pause" ? "paused" : body.action === "resume" ? "running" : "stopped";
      await memoryDb("hunter_openhands_sessions", "PATCH", `?job_id=eq.${id}`, { status });
      await memoryDb("hunter_jobs", "PATCH", `?id=eq.${id}`, { status: body.action === "stop" ? "rejected" : status });
      return NextResponse.json({ job_id: id, status });
    }
    if (body.action === "terminal") {
      if (session.status !== "paused") return NextResponse.json({ error: "Pause the agent before using the terminal." }, { status: 409 });
      const command = body.command;
      if (typeof command !== "string" || !command.trim() || command.length > 2000) return NextResponse.json({ error: "Enter a terminal command under 2,000 characters." }, { status: 400 });
      const requestId = crypto.randomUUID();
      await memoryDb("hunter_openhands_sessions", "PATCH", `?job_id=eq.${id}`, { terminal_command: command, terminal_request_id: requestId, terminal_response: null, terminal_response_id: null });
      const deadline = Date.now() + 125000;
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const latest = await memoryDb("hunter_openhands_sessions", "GET", `?job_id=eq.${id}&select=terminal_response,terminal_response_id,status`);
        if (latest[0]?.terminal_response_id === requestId) return NextResponse.json({ output: latest[0].terminal_response || "", request_id: requestId });
        if (latest[0]?.status === "stopped" || latest[0]?.status === "finished") break;
      }
      return NextResponse.json({ error: "Terminal command did not return before the session deadline." }, { status: 504 });
    }
    return NextResponse.json({ error: "Unknown session action." }, { status: 400 });
  } catch { return NextResponse.json({ error: "OpenHands session control failed." }, { status: 503 }); }
}
