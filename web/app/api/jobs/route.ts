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
  const filter = ids.length ? `id=in.(${ids.join(",")})` : recent ? `conversation_id=eq.${chat}` : "status=in.(awaiting_approval,queued,running)";
  try {
    const rows = await memoryDb("hunter_jobs", "GET", `?${filter}&select=id,target_name,status,result,created_at&order=created_at.${recent ? "desc" : "asc"}&limit=10`);
    if (recent) rows.reverse();
    const jobs = rows.map((r: { id: string; target_name: string; status: string; result: string | null; created_at: string }) => {
      const { report, steps } = splitActivity(r.result);
      const stopped = r.status === "failed" || r.status === "rejected";
      const reason = stopped ? report.trim().split("\n").pop()?.slice(0, 200) : undefined;
      return { id: r.id, target: r.target_name, status: r.status, createdAt: r.created_at, steps: steps.slice(-6), reason, report: r.status === "done" ? report : undefined };
    });
    return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not load job status." }, { status: 503 });
  }
}

/** Stops one unfinished job. The worker notices and ends the run. */
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  try {
    await memoryDb("hunter_jobs", "PATCH", `?id=eq.${id}&status=in.(awaiting_approval,queued,running)`, { status: "rejected", result: "Stopped by you.", access_grant_type: "none" });
    return NextResponse.json({ stopped: true });
  } catch {
    return NextResponse.json({ error: "Could not stop the job." }, { status: 503 });
  }
}
