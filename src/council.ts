import type { Config } from "./config";
import { fetchQuota, projectWeek, type Projection, type QuotaView } from "./quota";
import { memAvailableMb } from "./sh";
import { loadJob, updateJob } from "./store";

/** Council members started per convening: one delegate each from Claude, Codex and Gemini. */
export const COUNCIL_SIZE = 3;
/** Council lease: the pump starts counting staleMinutes from this point, not from the last heartbeat. */
export const COUNCIL_LEASE_MIN = 45;

/**
 * Whether a plan job may convene the council right now. A council is up to three extra high-effort agents,
 * so it needs Claude quota with room (ample or normal, never tight, exhausted or unknown), a week not
 * projected to run out early (the same rule that gates new plan turns), and enough free RAM above the floor
 * for three more agent processes. A missing member doesn't stop the council: low Codex quota only means
 * the GPT member is left out, and low or unreadable Gemini quota the Gemini member.
 */
export function councilVerdict(q: QuotaView, p: Pick<Projection, "planAllowed">, memMb: number, cfg: Config): { ok: boolean; noNewIdeas?: boolean; skip?: string[]; why: string } {
  const need = cfg.minFreeMemMb + COUNCIL_SIZE * (cfg.memPerWorkerMb ?? 500);
  if (!p.planAllowed) return { ok: false, noNewIdeas: true, why: "the week is on track to run out early" };
  if (q.state !== "ample" && q.state !== "normal") return { ok: false, why: `Claude quota is ${q.state} (${q.detail})` };
  if (memMb < need) return { ok: false, why: `${memMb} MB free, the council needs ${need} MB` };
  const skips: [string, string][] = [];
  if (!q.codexReview) skips.push(["GPT", "Codex quota is low"]);
  if (q.geminiSkip) skips.push(["Gemini", q.geminiSkip]);
  const why = [`quota ${q.state}, ${memMb} MB free`, ...skips.map(([m, r]) => `skip the ${m} member: ${r}`)].join("; ");
  return skips.length ? { ok: true, skip: skips.map(([m]) => m), why } : { ok: true, why };
}

/** `agentctl council-check <job>`: a fresh reading, taken right before a plan job convenes the council. */
export async function councilCheck(id: string, cfg: Config): Promise<{ ok: boolean; text: string }> {
  const live = () => {
    try {
      return loadJob(id);
    } catch {
      return null;
    }
  };
  const before = live();
  if (!before) return { ok: false, text: `STOP: unknown job ${id}` };
  if (before.mode !== "plan") return { ok: false, text: "COUNCIL_UNAVAILABLE: only plan jobs convene the council" };
  if (before.status !== "running") return { ok: false, text: `STOP: job ${id} is ${before.status}. Stop working and end your turn.` };
  const now = Date.now();
  const q = await fetchQuota(cfg, now);
  const v = councilVerdict(q, projectWeek(q, now), memAvailableMb(), cfg);
  // Decide on the fresh record under the job's lock: the pump may have reaped the job during the quota request.
  const job = updateJob(id, (j) => {
    if (j.status !== "running") return false;
    j.heartbeatAt = new Date().toISOString();
    if (v.ok) j.councilUntil = new Date(Date.now() + COUNCIL_LEASE_MIN * 60_000).toISOString();
    j.notes = [...(j.notes ?? []), `${j.heartbeatAt} council check: ${v.ok ? "ok" : "unavailable"} (${v.why})`].slice(-40);
  });
  if (!job || job.status !== "running") return { ok: false, text: `STOP: job ${id} is ${job?.status ?? "gone"}. Stop working and end your turn.` };
  return { ok: v.ok, text: v.ok ? `COUNCIL_OK: ${v.why}` : `${v.noNewIdeas ? "NO_NEW_IDEAS" : "COUNCIL_UNAVAILABLE"}: ${v.why}` };
}
