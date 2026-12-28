import { get, list } from "@vercel/blob";
import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RUN = /^[\w-]{1,100}$/;
const FILE = /^runs\/[\w-]{1,100}\/(attacks\/)?[\w-]+(\.[\w-]+){1,2}$/;
const escape = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

function page(title: string, links: [string, string][]) {
  const items = links.map(([href, label]) => `<li><a href="${escape(href)}">${escape(label)}</a></li>`).join("");
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>` +
    `<body style="font:16px/2 system-ui;padding:16px;word-break:break-all"><h3>${escape(title)}</h3><ul>${items || "<li>Nothing saved yet.</li>"}</ul>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/** Read-only view of the run files the Codespace saved to the private Blob store. */
export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const file = req.nextUrl.searchParams.get("file");
  const run = req.nextUrl.searchParams.get("run");
  try {
    if (file) {
      if (!FILE.test(file)) return NextResponse.json({ error: "Invalid file." }, { status: 400 });
      const found = await get(file, { access: "private" });
      if (!found || found.statusCode !== 200) return NextResponse.json({ error: "File not found." }, { status: 404 });
      // Always plain text: logs and tests come from untrusted targets.
      return new NextResponse(found.stream, { headers: {
        "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
    }
    if (run) {
      if (!RUN.test(run)) return NextResponse.json({ error: "Invalid run." }, { status: 400 });
      const { blobs } = await list({ prefix: `runs/${run}/` });
      return page(run, blobs.map(b => [`/api/artifacts?file=${encodeURIComponent(b.pathname)}`, b.pathname.slice(run.length + 6)]));
    }
    const folders: string[] = [];
    let cursor: string | undefined;
    do {
      const result = await list({ prefix: "runs/", mode: "folded", cursor });
      folders.push(...result.folders);
      cursor = result.hasMore ? result.cursor : undefined;
    } while (cursor);
    // Run names start with the date, so reverse order is newest first.
    return page("Saved runs", folders.sort().reverse().slice(0, 1000).map(f => {
      const name = f.slice(5).replace(/\/$/, "");
      return [`/api/artifacts?run=${encodeURIComponent(name)}`, name];
    }));
  } catch {
    return NextResponse.json({ error: "Could not read Blob storage. Check that a private store is connected to this project." }, { status: 503 });
  }
}
