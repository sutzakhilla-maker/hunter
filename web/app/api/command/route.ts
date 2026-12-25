import { NextRequest, NextResponse } from "next/server";
import { discover } from "../../../lib/discover";

export const runtime = "nodejs";
export const maxDuration = 60;

const HELP = `/find <topic> [@ecosystem]  search every ecosystem, or one (for example /find lending @sui)
/audit <target> <instruction>  queue an audit of a Solana/Anchor target you already prepared
/jobs  list recent audit jobs
/report <job id>  show a job's report`;

async function db(path: string, body?: unknown) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  const r = await fetch(`${url.replace(/\/$/, "")}/rest/v1/hunter_jobs${path}`, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Job queue returned ${r.status}. Was the hunter_jobs migration applied?`);
  return r.json();
}

async function run(text: string): Promise<string> {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  if (cmd === "/find") {
    const tag = rest.find(w => w.startsWith("@"));
    const topic = rest.filter(w => w !== tag).join(" ").slice(0, 120);
    return topic ? discover(topic, tag ? tag.slice(1).toLowerCase() : "all") : HELP;
  }
  if (cmd === "/audit") {
    const [target, ...words] = rest;
    const instruction = words.join(" ");
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(target || "") || !instruction || instruction.length > 500) return HELP;
    const [job] = await db("", { target_name: target, instruction });
    return `Queued job ${job.id.slice(0, 8)}. It runs only if the worker is on and targets/${target} is authorised there.`;
  }
  if (cmd === "/jobs" || cmd === "/report") {
    const jobs: any[] = await db("?order=created_at.desc&limit=20");
    if (cmd === "/jobs") return jobs.map(j => `${j.id.slice(0, 8)}  ${j.status}  ${j.target_name}: ${j.instruction}`).join("\n") || "No jobs yet.";
    const job = rest[0] && jobs.find(j => j.id.startsWith(rest[0]));
    if (!job) return "No recent job with that id. Try /jobs.";
    return `${job.status}\n\n${job.result || "No report yet."}\n\nModel findings need your review before you act on or submit them.`;
  }
  return HELP;
}

export async function POST(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  if (!expected) return NextResponse.json({ error: "HUNTER_ACCESS_PASSWORD is missing." }, { status: 503 });
  if (req.headers.get("x-hunter-password") !== expected) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });
  try {
    const { text } = await req.json();
    if (typeof text !== "string" || text.length > 700) return NextResponse.json({ error: "Command too long." }, { status: 400 });
    return NextResponse.json({ reply: await run(text) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Command failed." }, { status: 500 });
  }
}
