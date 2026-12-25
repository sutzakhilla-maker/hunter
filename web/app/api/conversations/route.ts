import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { memoryDb } from "../../../lib/memory";

export const runtime = "nodejs";

export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const conversations = await memoryDb("hunter_conversations", "GET", "?archived_at=is.null&select=id,title,created_at,updated_at&order=updated_at.desc&limit=100");
    return NextResponse.json({ conversations });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load conversations." }, { status: 503 }); }
}

export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body.id === "string") {
      const rows = await memoryDb("hunter_conversations", "GET", `?id=eq.${encodeURIComponent(body.id)}&select=id,title`);
      if (!rows.length) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
      const messages = await memoryDb("hunter_messages", "GET", `?conversation_id=eq.${encodeURIComponent(body.id)}&select=role,content,created_at&order=created_at.asc&limit=200`);
      return NextResponse.json({ conversation: rows[0], messages });
    }
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 72) : "New conversation";
    const rows = await memoryDb("hunter_conversations", "POST", "", { title: title || "New conversation" });
    return NextResponse.json({ conversation: rows[0] }, { status: 201 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Conversation request failed." }, { status: 503 }); }
}

export async function DELETE(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Conversation id is required." }, { status: 400 });
    await memoryDb("hunter_conversations", "DELETE", `?id=eq.${encodeURIComponent(id)}`);
    return NextResponse.json({ deleted: true });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not delete conversation." }, { status: 503 }); }
}
