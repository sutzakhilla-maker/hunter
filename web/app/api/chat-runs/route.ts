import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { memoryDb, saveExchange, PAUSED_REPLY } from "../../../lib/memory";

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

/** Pause a reply that is being written. The chat route sees this and aborts the model call. */
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id, action } = await req.json().catch(() => ({}));
  if (action !== "pause" || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const paused = await memoryDb("hunter_chat_runs", "PATCH", `?run_id=eq.${id}&status=eq.running`, { status: "interrupted", updated_at: new Date().toISOString() });
    if (!paused.length) {
      const [run] = await memoryDb("hunter_chat_runs", "GET", `?run_id=eq.${id}&select=status,conversation_id`);
      if (!run) return NextResponse.json({ error: "Run not found." }, { status: 404 });
      return NextResponse.json({ paused: false, conversationId: run.conversation_id });
    }
    // Keep the request in the chat, so "carry on" in any words has something to continue.
    const conversationId = await saveExchange(paused[0].conversation_id, paused[0].user_message, PAUSED_REPLY);
    await memoryDb("hunter_chat_runs", "PATCH", `?run_id=eq.${id}`, { conversation_id: conversationId });
    return NextResponse.json({ paused: true, conversationId });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not pause." }, { status: 503 });
  }
}
