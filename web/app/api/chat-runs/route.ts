import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { memoryDb } from "../../../lib/memory";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid run id." }, { status: 400 });
  try {
    const rows = await memoryDb("hunter_chat_runs", "GET", `?run_id=eq.${id}&select=run_id,status,assistant_reply,error_text,conversation_id,updated_at,user_message,messages_json`);
    if (!rows.length) return NextResponse.json({ error: "Run not found." }, { status: 404 });
    return NextResponse.json(rows[0], { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not recover chat run." }, { status: 503 });
  }
}
