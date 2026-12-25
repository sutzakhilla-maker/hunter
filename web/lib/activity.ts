// The worker keeps real progress steps at the end of hunter_jobs.result.
const MARK = "@@ACTIVITY ";

export function splitActivity(result: string | null | undefined): { report: string; steps: string[] } {
  const text = result || "";
  const at = text.startsWith(MARK) ? 0 : text.lastIndexOf("\n" + MARK);
  if (at < 0) return { report: text, steps: [] };
  try {
    const steps = JSON.parse(text.slice(text.indexOf(MARK, at) + MARK.length));
    if (Array.isArray(steps)) return { report: text.slice(0, at), steps: steps.filter((s): s is string => typeof s === "string") };
  } catch { /* Not an activity trailer. */ }
  return { report: text, steps: [] };
}
