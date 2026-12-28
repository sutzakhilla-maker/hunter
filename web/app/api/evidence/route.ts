import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { memoryDb } from "../../../lib/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
}[c] || c));

function section(title: string, body: string) {
  return `<section><h2>${esc(title)}</h2>${body || "<p>None recorded.</p>"}</section>`;
}

function artifactLink(path: unknown) {
  const value = String(path || "");
  if (!/^runs\/[\w-]{1,100}\/(attacks\/)?[\w-]+(\.[\w-]+){1,2}$/.test(value)) return "";
  return `<p><a href="/api/artifacts?file=${encodeURIComponent(value)}">Open private artifact: ${esc(value)}</a></p>`;
}

function cards(rows: any[], render: (row: any) => string) {
  return rows.map(row => `<article>${render(row)}</article>`).join("");
}

/** Owner-authenticated evidence view for one completed Hunter job. */
export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const job = req.nextUrl.searchParams.get("job") || "";
  if (!/^[0-9a-f-]{36}$/i.test(job)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  try {
    const filter = "?job_id=eq." + job + "&select=";
    const [evidence, simulations, reviews, fixes] = await Promise.all([
      memoryDb("hunter_job_evidence", "GET", filter + "id,evidence_type,status,title,artifact_path,blob_pathname,payload,created_at&order=created_at.asc&limit=100"),
      memoryDb("hunter_simulation_runs", "GET", filter + "provider,sandbox_id,target_name,target_digest,command,network_policy,status,exit_code,started_at,finished_at,stdout,stderr,artifact_path,blob_pathname,error&order=created_at.asc&limit=50"),
      memoryDb("hunter_independent_reviews", "GET", filter + "finding_ref,reviewer,verdict,notes,evidence,created_at&order=created_at.asc&limit=50"),
      memoryDb("hunter_fix_verifications", "GET", filter + "finding_ref,patch_ref,original_reproducer_passed,regressions_passed,patch_scope_matches,independent_review_passed,verdict,evidence,created_at&order=created_at.asc&limit=50"),
    ]);
    const evidenceHtml = cards(evidence, row => `<h3>${esc(row.title || row.evidence_type)} · ${esc(row.status)}</h3><p>${esc(row.created_at)}</p>${artifactLink(row.blob_pathname || row.artifact_path)}<pre>${esc(JSON.stringify(row.payload || {}, null, 2))}</pre>`);
    const simulationHtml = cards(simulations, row => `<h3>Daytona · ${esc(row.status)} · exit ${esc(row.exit_code)}</h3><p>Sandbox: ${esc(row.sandbox_id || "not created")} · Network: ${esc(row.network_policy)} · Target digest: ${esc(row.target_digest || "not recorded")}</p><p>Command: <code>${esc(JSON.stringify(row.command || []))}</code></p>${artifactLink(row.blob_pathname || row.artifact_path)}${row.error ? `<p class="error">${esc(row.error)}</p>` : ""}<h4>stdout</h4><pre>${esc(row.stdout || "")}</pre><h4>stderr</h4><pre>${esc(row.stderr || "")}</pre>`);
    const reviewHtml = cards(reviews, row => `<h3>${esc(row.reviewer)} · ${esc(row.verdict)}</h3><p>${esc(row.finding_ref || "")}</p><pre>${esc(row.notes || "")}</pre>`);
    const fixHtml = cards(fixes, row => `<h3>Fix verification · ${esc(row.verdict)}</h3><p>Finding: ${esc(row.finding_ref || "")} · Patch: ${esc(row.patch_ref || "")}</p>${artifactLink(row.patch_ref)}<ul><li>Original reproducer: ${row.original_reproducer_passed ? "passed" : "not passed"}</li><li>Regressions: ${row.regressions_passed ? "passed" : "not passed"}</li><li>Patch scope: ${row.patch_scope_matches ? "passed" : "not passed"}</li><li>Independent fix review: ${row.independent_review_passed ? "passed" : "not passed"}</li></ul><pre>${esc(JSON.stringify(row.evidence || {}, null, 2))}</pre>`);
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hunter evidence</title><style>body{font:15px/1.55 system-ui;max-width:960px;margin:24px auto;padding:0 16px;color:#ddd;background:#111}h1,h2{line-height:1.2}section{margin:28px 0}article{border:1px solid #444;border-radius:10px;padding:14px;margin:12px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#1b1b1b;padding:12px;border-radius:8px;max-height:480px;overflow:auto}a{color:#8ab4ff}code{overflow-wrap:anywhere}.error{color:#ff9d9d}</style></head><body><h1>Hunter execution evidence</h1><p>Job: ${esc(job)}</p>${section("Audit and evidence records", evidenceHtml)}${section("Simulation runs", simulationHtml)}${section("Independent reviews", reviewHtml)}${section("Fix verification", fixHtml)}</body></html>`;
    return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "Could not load Hunter evidence. Check the evidence lifecycle migration and worker database access." }, { status: 503 });
  }
}
