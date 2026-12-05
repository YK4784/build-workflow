// While self-update is off: a read-only check of how far the live checkout (the one agentctl.ts runs from) is behind
// its origin's default branch, so a merged umbrella PR that never got pulled shows up as a fault. It never fetches,
// merges, pulls, checks out, resets or stashes: origin's tip comes from `git ls-remote`, as recheckLocalSync does.
import { REPO_ROOT, type Config } from "./config";
import { originDefaultBranch, short, type SelfUpdateIO } from "./selfupdate";

/** state.json's `liveCheckout`. Only the pump's tick writes it, and only while `selfUpdate` is off. */
export type LiveCheckoutState = {
  /** When the check last ran, whether it worked or not. */
  checkedAt: string;
  /** The checkout checked, as found at run time (never written into a tracked file). */
  path: string;
  /** The branch the checkout is on ("" when detached). */
  branch?: string;
  /** Origin's default branch. */
  defaultBranch?: string;
  head?: string;
  /** Origin's tip of its default branch, from `git ls-remote`. */
  target?: string;
  /** How many commits HEAD is behind `target`. Absent while behind when origin's tip isn't fetched into the checkout yet:
   *  then HEAD doesn't contain it, but whether HEAD could fast-forward to it (or has diverged) is unknown. */
  behind?: number;
  /** Tracked files with uncommitted changes. */
  dirty?: boolean;
  dirtyFiles?: number;
  /** When the current behind spell started. Kept across checks that find the checkout behind (origin's tip may move on
   *  meanwhile); cleared by the first check that doesn't: HEAD contains origin's tip, or it's off the default branch. */
  behindSince?: string;
  /** Why the last check failed. The reading before it is kept. */
  error?: string;
};

export type LiveCheckoutIO = Pick<SelfUpdateIO, "git" | "paused" | "log" | "now">;

/** How often the check runs at most. */
export const LIVE_CHECK_MINUTES = 60;
/** The same limit as recheckLocalSync's git calls: a hung `ls-remote` mustn't hold up the tick. */
const GIT_MS = 30_000;
const MIN = 60_000;

const clean = (s: string, max = 200) => s.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>").replace(/\s+/g, " ").trim().slice(0, max);

type Reading = Omit<LiveCheckoutState, "checkedAt" | "path" | "behindSince" | "error"> & { isBehind: boolean };

/** Where the live checkout stands against origin's tip, read-only. Throws when a git call fails. */
export async function readLiveCheckout(io: Pick<SelfUpdateIO, "git">): Promise<Reading> {
  const out = async (args: string[]) => {
    const r = await io.git(args, GIT_MS);
    if (r.code !== 0) throw new Error(`git ${args[0]} failed: ${clean(r.stderr || r.stdout || `exit ${r.code}`, 160)}`);
    return r.stdout.trim();
  };
  const branch = (await io.git(["symbolic-ref", "--short", "-q", "HEAD"], GIT_MS)).stdout.trim();
  // One call gives origin's current default branch and its tip. Asked of origin, not the checkout's cached origin/HEAD,
  // which a fetch never refreshes, so a renamed default branch is followed.
  const sym = await out(["ls-remote", "--symref", "origin", "HEAD"]);
  let defaultBranch = sym.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m)?.[1] ?? "";
  let target = defaultBranch ? (sym.match(/^([0-9a-f]{40,64})\s+HEAD$/m)?.[1] ?? "") : "";
  if (!defaultBranch) defaultBranch = await originDefaultBranch(io, GIT_MS); // a server that doesn't advertise the symref
  if (!target) target = (await out(["ls-remote", "--exit-code", "origin", `refs/heads/${defaultBranch}`])).split(/\s/)[0];
  if (!/^[0-9a-f]{40,64}$/.test(target)) throw new Error(`git ls-remote gave no sha for ${defaultBranch}`);
  const head = await out(["rev-parse", "--verify", "HEAD^{commit}"]);
  const status = await out(["status", "--porcelain", "--untracked-files=no"]);
  const dirtyFiles = status ? status.split("\n").length : 0;
  const base = { branch, defaultBranch, head, target, dirty: dirtyFiles > 0, ...(dirtyFiles ? { dirtyFiles } : {}) };
  // Off-branch, ahead or diverged aren't "behind" here (and end a behind spell): self-update's own skip reasons cover
  // those when it's on.
  if (branch !== defaultBranch || head === target) return { ...base, isBehind: false };
  // Origin's tip not in the checkout yet: then HEAD can't contain it, so what was merged isn't running. HEAD is behind
  // (count unknown) or has diverged, which can't be told apart without a fetch; `behind` stays absent, and the fault says so.
  if ((await io.git(["cat-file", "-e", `${target}^{commit}`], GIT_MS)).code !== 0) return { ...base, isBehind: true };
  const anc = await io.git(["merge-base", "--is-ancestor", head, target], GIT_MS);
  if (anc.code > 1) throw new Error(`git merge-base failed: ${clean(anc.stderr, 160)}`);
  if (anc.code !== 0) return { ...base, isBehind: false };
  const behind = Number(await out(["rev-list", "--count", `${head}..${target}`]));
  return { ...base, isBehind: true, ...(Number.isInteger(behind) && behind > 0 ? { behind } : {}) };
}

/**
 * The live-checkout part of a tick. Call it outside a dry run. With `selfUpdate` on it drops state.liveCheckout (self-update
 * covers the checkout then); while paused it does nothing; otherwise it checks at most every LIVE_CHECK_MINUTES. Never throws:
 * a failed check keeps the last reading with `error` set. Changes only state.liveCheckout.
 */
export async function liveCheckoutTick(cfg: Pick<Config, "selfUpdate">, state: { liveCheckout?: LiveCheckoutState }, io: LiveCheckoutIO, path = REPO_ROOT): Promise<"off" | "paused" | "recent" | "checked" | "failed"> {
  if (cfg.selfUpdate) {
    delete state.liveCheckout;
    return "off";
  }
  try {
    if (io.paused()) return "paused";
    const prev = state.liveCheckout;
    const now = io.now();
    const last = prev ? Date.parse(prev.checkedAt) : NaN;
    // A clock that went back runs it again rather than waiting out a checkedAt in the future.
    if (Number.isFinite(last) && last <= now && now - last < LIVE_CHECK_MINUTES * MIN) return "recent";
    const at = new Date(now).toISOString();
    try {
      const { isBehind, ...r } = await readLiveCheckout(io);
      const behindSince = isBehind ? (prev?.behindSince ?? at) : undefined;
      if (isBehind && !prev?.behindSince) io.log(`live checkout: ${short(r.head!)} is behind origin/${r.defaultBranch} (${short(r.target!)})${r.behind ? ` by ${r.behind} commit(s)` : ""}; selfUpdate is off, so it stays there until pulled`);
      if (!isBehind && prev?.behindSince) io.log(`live checkout: no longer behind origin/${r.defaultBranch}`);
      state.liveCheckout = { checkedAt: at, path, ...r, ...(behindSince ? { behindSince } : {}) };
      return "checked";
    } catch (e) {
      const error = clean((e as Error)?.message ?? String(e));
      if (prev?.error !== error) io.log(`live checkout check failed: ${error}`);
      state.liveCheckout = { ...prev, checkedAt: at, path: prev?.path ?? path, error };
      return "failed";
    }
  } catch (e) {
    // io.paused() or io.now() threw: nothing to record, and the tick goes on.
    try {
      io.log(`live checkout check failed: ${clean((e as Error)?.message ?? String(e))}`);
    } catch {}
    return "failed";
  }
}

/** Behind spells this old make the `live-checkout-behind` fault. */
export const LIVE_CHECKOUT_BEHIND_HOURS = 24;

/** Whether the live checkout has been behind origin for LIVE_CHECKOUT_BEHIND_HOURS. */
export function liveCheckoutStale(lc: LiveCheckoutState | undefined, now: number): boolean {
  const since = lc?.behindSince ? Date.parse(lc.behindSince) : NaN;
  return Number.isFinite(since) && now - since >= LIVE_CHECKOUT_BEHIND_HOURS * 60 * MIN;
}

/** "N commits behind origin/<default>", or "behind origin/<default>" when the count is unknown. */
export function behindText(lc: Pick<LiveCheckoutState, "behind" | "defaultBranch">): string {
  const n = lc.behind;
  return `${n ? `${n} commit${n === 1 ? "" : "s"} ` : ""}behind origin/${lc.defaultBranch ?? "its default branch"}`;
}

/**
 * What `doctor` adds to its "live checkout self-update" line while `selfUpdate` is off: nothing while current, else
 * "N commits behind origin/<default> since <utc>", ok for the first LIVE_CHECKOUT_BEHIND_HOURS and warn after. State only.
 */
export function describeLiveCheckout(lc: LiveCheckoutState | undefined, now: number): { status: "ok" | "warn"; note: string } | null {
  if (!lc?.behindSince) return null;
  return { status: liveCheckoutStale(lc, now) ? "warn" : "ok", note: `${behindText(lc)} since ${lc.behindSince.slice(0, 16).replace("T", " ")} UTC` };
}
