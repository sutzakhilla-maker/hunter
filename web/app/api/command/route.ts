import { NextRequest, NextResponse } from "next/server";
import { discover } from "../../../lib/discover";

export const runtime = "nodejs";
export const maxDuration = 60;

const HELP = `/find <topic> [@ecosystem]  passive public-source search
/audit <prepared-target> <instruction>  request Codespace execution approval
/jobs  list recent audit jobs
/report <job id>  show a job's report`;

async function db(path: string, body?: unknown, method?: string) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  const r = await fetch(`${url.replace(/\/$/, "")}/rest/v1/hunter_jobs${path}`, {
    method: method || (body ? "POST" : "GET"), cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Job queue returned ${r.status}. Was the hunter_jobs migration applied?`);
  return r.json();
}

async function persistentAccessEnabled() {\n  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;\n  if (!url || !key) return false;\n  const r = await fetch(`${url.replace(/\\/$/, "")}/rest/v1/hunter_access_grants?id=eq.true&select=enabled`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });\n  if (!r.ok) return false;\n  const rows = await r.json(); return rows[0]?.enabled === true;\n}\n\nasync function run(text: string): Promise<{reply:string; approval?:{id:string;target:string;instruction:string}}> {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  if (cmd === "/find") {
    const tag = rest.find(w => w.startsWith("@"));
    const topic = rest.filter(w => w !== tag).join(" ").slice(0, 120);
    return { reply: topic ? await discover(topic, tag ? tag.slice(1).toLowerCase() : "all") : HELP };
  }
  if (cmd === "/audit") {
    const [target, ...words] = rest, instruction = words.join(" ");
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(target || "") || !instruction || instruction.length > 500)
      return { reply: HELP };
    const always = await persistentAccessEnabled();\n    const [job] = await db("", { target_name: target, instruction, status: always ? "queued" : "awaiting_approval", approval_mode: always ? "always" : null });
    return { reply: `Hunter prepared an execution request for targets/${target}. Nothing will run until you approve Codespace access.`,
      approval: { id: job.id, target, instruction } };
  }
  if (cmd === "/jobs" || cmd === "/report") {
    const jobs: any[] = await db("?order=created_at.desc&limit=20");
    if (cmd === "/jobs") return { reply: jobs.map(j => `${j.id.slice(0, 8)}  ${j.status}  ${j.target_name}: ${j.instruction}`).join("\n") || "No jobs yet." };
    const job = rest[0] && jobs.find(j => j.id.startsWith(rest[0]));
    if (!job) return { reply: "No recent job with that id. Try /jobs." };
    return { reply: `${job.status}\n\n${job.result || "No report yet."}\n\nFindings require human review before disclosure.` };
  }
  return { reply: HELP };
}

export async function POST(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  if (!expected) return NextResponse.json({ error: "HUNTER_ACCESS_PASSWORD is missing." }, { status: 503 });
  if (req.headers.get("x-hunter-password") !== expected) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });
  try {
    const { text } = await req.json();
    if (typeof text !== "string" || text.length > 700) return NextResponse.json({ error: "Command too long." }, { status: 400 });
    return NextResponse.json(await run(text));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Command failed." }, { status: 500 });
  }
}
