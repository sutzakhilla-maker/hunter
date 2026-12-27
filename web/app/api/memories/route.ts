import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { memoryDb } from "../../../lib/memory";

export const runtime = "nodejs";

export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const [memories, settings] = await Promise.all([
      memoryDb("hunter_memories", "GET", "?select=id,content,category,importance,active,created_at,updated_at&order=updated_at.desc&limit=200"),
      memoryDb("hunter_memory_settings", "GET", "?id=eq.1&select=enabled,auto_save")
    ]);
    return NextResponse.json({ memories, settings: settings[0] || { enabled: true, auto_save: true } });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load memories." }, { status: 503 }); }
}

export async function PATCH(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const body = await req.json();
    if (body.action === "settings") {
      const enabled = typeof body.enabled === "boolean" ? body.enabled : true;
      const auto_save = typeof body.autoSave === "boolean" ? body.autoSave : true;
      const rows = await memoryDb("hunter_memory_settings", "PATCH", "?id=eq.1", { enabled, auto_save, updated_at: new Date().toISOString() });
      return NextResponse.json({ settings: rows[0] });
    }
    if (typeof body.id !== "string") return NextResponse.json({ error: "Memory id is required." }, { status: 400 });
    const update: Record<string, unknown> = {};
    if (typeof body.content === "string") {
      const content = body.content.trim();
      if (content.length < 3 || content.length > 1200) return NextResponse.json({ error: "Memory must be between 3 and 1,200 characters." }, { status: 400 });
      update.content = content;
    }
    if (typeof body.active === "boolean") update.active = body.active;
    if (typeof body.category === "string" && ["preference","project","decision","context"].includes(body.category)) update.category = body.category;
    update.updated_at = new Date().toISOString();
    const rows = await memoryDb("hunter_memories", "PATCH", `?id=eq.${encodeURIComponent(body.id)}`, update);
    if (!rows.length) return NextResponse.json({ error: "Memory not found." }, { status: 404 });
    return NextResponse.json({ memory: rows[0] });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not update memory." }, { status: 503 }); }
}

export async function DELETE(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) await memoryDb("hunter_memories", "DELETE", `?id=eq.${encodeURIComponent(id)}`);
    else {
      // "Delete all" also clears everything Hunter could recall it from. Unfinished jobs stay.
      await memoryDb("hunter_memories", "DELETE", "?id=not.is.null");
      await memoryDb("hunter_chat_runs", "DELETE", "?run_id=not.is.null");
      await memoryDb("hunter_jobs", "DELETE", "?status=in.(done,failed,rejected)");
      await memoryDb("hunter_conversations", "DELETE", "?id=not.is.null");
    }
    return NextResponse.json({ deleted: true });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not delete memories." }, { status: 503 }); }
}
