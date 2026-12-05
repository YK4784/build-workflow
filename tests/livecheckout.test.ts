import { describe, expect, test } from "bun:test";
import { faultsFrom, pipelineFaults, type PipelineFault } from "../src/faults";
import { describeLiveCheckout, LIVE_CHECK_MINUTES, LIVE_CHECKOUT_BEHIND_HOURS, liveCheckoutTick, type LiveCheckoutIO, type LiveCheckoutState } from "../src/livecheckout";
import type { Result } from "../src/sh";

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const err = (code: number, stderr = ""): Result => ({ code, stdout: "", stderr });

// Shas on origin's main, oldest first. A head outside this list has diverged.
const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const X = "e".repeat(40);
const T0 = Date.parse("2026-12-05T08:00:00Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const PATH = "/srv/pipeline";
const iso = (ms: number) => new Date(ms).toISOString();

type World = {
  branch: string;
  head: string;
  /** Origin's tip of main. */
  origin: string;
  history: string[];
  /** Commits the checkout has objects for (T3 fetches into it now and then). */
  local: string[];
  dirtyFiles: number;
  lsRemoteFails: boolean;
  throws: boolean;
  paused: boolean;
  /** The checkout's cached origin/HEAD, if any (never refreshed by a fetch). */
  originHead: string;
  /** Origin's actual default branch. */
  originDefault: string;
  /** Whether origin advertises its HEAD symref in ls-remote. */
  symref: boolean;
};

/** A fake live checkout behind the SelfUpdateIO.git seam: read-only git against a linear history. */
function fake(over: Partial<World> = {}) {
  const w: World = { branch: "main", head: A, origin: C, history: [A, B, C], local: [A, B, C], dirtyFiles: 0, lsRemoteFails: false, throws: false, paused: false, originHead: "main", originDefault: "main", symref: true, ...over };
  const calls: string[] = [];
  const logs: string[] = [];
  let clock = T0;
  const idx = (s: string) => w.history.indexOf(s);
  const io: LiveCheckoutIO = {
    git: async (args) => {
      const a = args.join(" ");
      calls.push(a);
      if (w.throws) throw new Error("spawn git ENOENT");
      if (a === "symbolic-ref --short -q HEAD") return w.branch ? ok(`${w.branch}\n`) : err(1);
      if (a === "symbolic-ref --short -q refs/remotes/origin/HEAD") return w.originHead ? ok(`origin/${w.originHead}\n`) : err(1);
      if (args[0] === "ls-remote" && w.lsRemoteFails) return err(128, "fatal: unable to access 'https://example.test/x.git/': Could not resolve host");
      if (a === "ls-remote --symref origin HEAD") return ok(`${w.symref ? `ref: refs/heads/${w.originDefault}\tHEAD\n` : ""}${w.origin}\tHEAD\n`);
      if (a === `ls-remote --exit-code origin refs/heads/${w.originDefault}`) return ok(`${w.origin}\trefs/heads/${w.originDefault}\n`);
      if (a === "rev-parse --verify HEAD^{commit}") return ok(`${w.head}\n`);
      if (a === "status --porcelain --untracked-files=no") return ok(Array.from({ length: w.dirtyFiles }, (_, i) => ` M f${i}.ts`).join("\n") + (w.dirtyFiles ? "\n" : ""));
      if (args[0] === "cat-file") return w.local.includes(args[2].replace("^{commit}", "")) ? ok() : err(1);
      if (args[0] === "merge-base") return idx(args[2]) >= 0 && idx(args[3]) >= 0 && idx(args[2]) <= idx(args[3]) ? ok() : err(1);
      if (args[0] === "rev-list") {
        const [from, to] = args[2].split("..");
        return ok(`${idx(to) - idx(from)}\n`);
      }
      throw new Error(`unexpected git ${a}`);
    },
    paused: () => w.paused,
    log: (m) => logs.push(m),
    now: () => clock,
  };
  return { w, io, calls, logs, advance: (ms: number) => (clock += ms), at: () => clock };
}

const OFF = { selfUpdate: false };
/** Every git subcommand that changes anything, or talks to origin beyond ls-remote. */
const FORBIDDEN = /^(fetch|merge |pull|reset|checkout|stash|switch|rebase|commit|push|clean|restore)\b/;

describe("liveCheckoutTick: the behind spell", () => {
  test("behind: records the reading and behindSince; a later tick still behind keeps behindSince; current clears it", async () => {
    const f = fake();
    const state: { liveCheckout?: LiveCheckoutState } = {};
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("checked");
    expect(state.liveCheckout).toEqual({ checkedAt: iso(T0), path: PATH, branch: "main", defaultBranch: "main", head: A, target: C, behind: 2, dirty: false, behindSince: iso(T0) });
    expect(f.logs).toHaveLength(1);

    // An hour later, origin has moved on and the checkout is still behind: the spell goes on.
    f.advance(HOUR);
    f.w.history.push(X);
    f.w.local.push(X);
    f.w.origin = X;
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("checked");
    expect(state.liveCheckout).toMatchObject({ checkedAt: iso(T0 + HOUR), target: X, behind: 3, behindSince: iso(T0) });
    expect(f.logs).toHaveLength(1);

    // Pulled by hand: current, the spell is over.
    f.advance(HOUR);
    f.w.head = X;
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(state.liveCheckout).toEqual({ checkedAt: iso(T0 + 2 * HOUR), path: PATH, branch: "main", defaultBranch: "main", head: X, target: X, dirty: false });
    expect(f.logs.at(-1)).toBe("live checkout: no longer behind origin/main");
  });

  test("origin's tip not fetched into the checkout yet: behind, count unknown", async () => {
    const f = fake({ local: [A, B] });
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(state.liveCheckout).toMatchObject({ head: A, target: C, behindSince: iso(T0) });
    expect(state.liveCheckout!.behind).toBeUndefined();
    expect(f.calls).not.toContain(expect.stringMatching(/^(merge-base|rev-list)/));
  });

  test("off-branch, ahead and diverged aren't behind, and end a spell", async () => {
    for (const over of [{ branch: "feature" }, { branch: "" }, { head: C, origin: B }, { head: X, origin: C }] as Partial<World>[]) {
      const f = fake(over);
      const state: { liveCheckout?: LiveCheckoutState } = { liveCheckout: { checkedAt: iso(T0 - 2 * HOUR), path: PATH, behindSince: iso(T0 - 30 * HOUR) } };
      expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("checked");
      expect(state.liveCheckout!.behindSince).toBeUndefined();
      expect(state.liveCheckout!.error).toBeUndefined();
    }
  });

  test("counts tracked files with uncommitted changes", async () => {
    const f = fake({ dirtyFiles: 5 });
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(state.liveCheckout).toMatchObject({ dirty: true, dirtyFiles: 5, behind: 2 });
  });

  test("one ls-remote gives origin's default branch and tip, within the short limit; the cached origin/HEAD isn't read", async () => {
    const f = fake();
    const timeouts: number[] = [];
    const git = f.io.git;
    f.io.git = (args, ms) => (timeouts.push(ms), git(args, ms));
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(f.calls.filter((c) => c.startsWith("ls-remote"))).toEqual(["ls-remote --symref origin HEAD"]);
    expect(f.calls).not.toContain("symbolic-ref --short -q refs/remotes/origin/HEAD");
    expect(state.liveCheckout).toMatchObject({ defaultBranch: "main", target: C, behind: 2 });
    expect(Math.max(...timeouts)).toBe(30_000);
  });

  test("origin renamed its default branch: followed, though the cached origin/HEAD still names the old one", async () => {
    const f = fake({ branch: "trunk", originHead: "main", originDefault: "trunk" });
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(state.liveCheckout).toMatchObject({ branch: "trunk", defaultBranch: "trunk", behind: 2, behindSince: iso(T0) });
  });

  test("a server that doesn't advertise its HEAD symref: the cached origin/HEAD, then that branch's tip", async () => {
    const f = fake({ symref: false });
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(f.calls.filter((c) => /^(ls-remote|symbolic-ref --short -q refs)/.test(c))).toEqual([
      "ls-remote --symref origin HEAD", "symbolic-ref --short -q refs/remotes/origin/HEAD", "ls-remote --exit-code origin refs/heads/main",
    ]);
    expect(state.liveCheckout).toMatchObject({ defaultBranch: "main", target: C, behind: 2 });
  });
});

describe("liveCheckoutTick: when it runs", () => {
  test("at most once an hour", async () => {
    const f = fake();
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    const n = f.calls.length;
    f.advance(LIVE_CHECK_MINUTES * MIN - 1);
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("recent");
    expect(f.calls).toHaveLength(n);
    f.advance(1);
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("checked");
    expect(f.calls.length).toBeGreaterThan(n);
  });

  test("a checkedAt in the future (the clock went back) doesn't stop it", async () => {
    const f = fake();
    const state: { liveCheckout?: LiveCheckoutState } = { liveCheckout: { checkedAt: iso(T0 + 5 * HOUR), path: PATH } };
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("checked");
  });

  test("never while paused: no git, and the reading stays", async () => {
    const f = fake({ paused: true });
    const before: LiveCheckoutState = { checkedAt: iso(T0 - 5 * HOUR), path: PATH, head: A, target: C, behindSince: iso(T0 - 30 * HOUR) };
    const state = { liveCheckout: { ...before } };
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("paused");
    expect(f.calls).toEqual([]);
    expect(state.liveCheckout).toEqual(before);
  });

  test("with selfUpdate on: drops state.liveCheckout and runs no git", async () => {
    const f = fake();
    const state: { liveCheckout?: LiveCheckoutState } = { liveCheckout: { checkedAt: iso(T0 - 5 * HOUR), path: PATH, behindSince: iso(T0 - 30 * HOUR) } };
    expect(await liveCheckoutTick({ selfUpdate: true }, state, f.io, PATH)).toBe("off");
    expect(state.liveCheckout).toBeUndefined();
    expect(f.calls).toEqual([]);
  });

  test("read-only: across every case, no fetch, merge, pull, reset, checkout or stash", async () => {
    const worlds: Partial<World>[] = [{}, { local: [A, B] }, { head: C, origin: B }, { head: X }, { branch: "dev" }, { dirtyFiles: 2 }, { symref: false }, { symref: false, originHead: "" }, { lsRemoteFails: true }];
    const all: string[] = [];
    for (const over of worlds) {
      const f = fake(over);
      await liveCheckoutTick(OFF, {}, f.io, PATH);
      all.push(...f.calls);
    }
    expect(all.length).toBeGreaterThan(20);
    expect(all.filter((c) => FORBIDDEN.test(c))).toEqual([]);
    // The only commands it uses at all.
    expect([...new Set(all.map((c) => c.split(" ")[0]))].sort()).toEqual(["cat-file", "ls-remote", "merge-base", "rev-list", "rev-parse", "status", "symbolic-ref"]);
  });
});

describe("liveCheckoutTick: failures", () => {
  const prev: LiveCheckoutState = { checkedAt: iso(T0 - 2 * HOUR), path: PATH, branch: "main", defaultBranch: "main", head: A, target: B, behind: 1, dirty: false, behindSince: iso(T0 - 30 * HOUR) };

  test("a failing ls-remote sets error and keeps the last reading", async () => {
    const f = fake({ lsRemoteFails: true });
    const state = { liveCheckout: { ...prev } };
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("failed");
    expect(state.liveCheckout).toEqual({ ...prev, checkedAt: iso(T0), error: "git ls-remote failed: fatal: unable to access '<url> Could not resolve host" });
    // Logged once per distinct error, not every hour.
    f.advance(HOUR);
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(f.logs.filter((l) => l.includes("failed"))).toHaveLength(1);
    // The next good check clears the error.
    f.advance(HOUR);
    f.w.lsRemoteFails = false;
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(state.liveCheckout.error).toBeUndefined();
    expect(state.liveCheckout).toMatchObject({ target: C, behind: 2, behindSince: prev.behindSince });
  });

  test("a git call that throws doesn't throw out of the tick, and keeps the last reading", async () => {
    const f = fake({ throws: true });
    const state = { liveCheckout: { ...prev } };
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("failed");
    expect(state.liveCheckout).toEqual({ ...prev, checkedAt: iso(T0), error: "spawn git ENOENT" });
  });

  test("a first check that fails records just the error", async () => {
    const f = fake({ lsRemoteFails: true });
    const state: { liveCheckout?: LiveCheckoutState } = {};
    await liveCheckoutTick(OFF, state, f.io, PATH);
    expect(Object.keys(state.liveCheckout!).sort()).toEqual(["checkedAt", "error", "path"]);
    expect(state.liveCheckout!.error).toStartWith("git ls-remote failed");
  });

  test("an IO that throws on paused() or now() still doesn't throw", async () => {
    const f = fake();
    f.io.paused = () => {
      throw new Error("EACCES");
    };
    const state: { liveCheckout?: LiveCheckoutState } = {};
    expect(await liveCheckoutTick(OFF, state, f.io, PATH)).toBe("failed");
    expect(state.liveCheckout).toBeUndefined();
  });
});

describe("live-checkout-behind fault", () => {
  const HOME = "/home/me";
  const reading = (hours: number, over: Partial<LiveCheckoutState> = {}): LiveCheckoutState => ({
    checkedAt: iso(T0 - 10 * MIN), path: `${HOME}/src/build-workflow`, branch: "main", defaultBranch: "main", head: A, target: C, behind: 10, dirty: false, behindSince: iso(T0 - hours * HOUR), ...over,
  });
  const faults = (lc?: LiveCheckoutState, extra: Record<string, unknown> = {}): PipelineFault[] =>
    pipelineFaults({ now: T0, statusAt: iso(T0 - MIN), jobs: [], home: HOME, liveCheckout: lc, ...extra }).filter((f) => f.kind === "live-checkout-behind");

  test(`fires at ${LIVE_CHECKOUT_BEHIND_HOURS}h behind, not a minute before`, () => {
    expect(faults(reading(LIVE_CHECKOUT_BEHIND_HOURS - 1 / 60))).toEqual([]);
    expect(faults(reading(LIVE_CHECKOUT_BEHIND_HOURS))).toHaveLength(1);
  });

  test("clean: the count in the title, shas in the detail, pull or turn on selfUpdate", () => {
    const [f] = faults(reading(30));
    expect(f).toEqual({
      kind: "live-checkout-behind",
      title: "The pipeline is running code 10 commits behind origin/main",
      detail: "Behind since 2026-12-04 02:00 UTC (over 24h): the live checkout is at aaaaaaa, origin/main at ccccccc, so what was merged since isn't running",
      action: 'Run `git -C ~/src/build-workflow pull --ff-only origin main`, or set `"selfUpdate": true` in ~/.agent-workflow/config.json',
      since: iso(T0 - 30 * HOUR),
    });
  });

  test("dirty: the file count in the detail, and set them aside first", () => {
    const [f] = faults(reading(30, { dirty: true, dirtyFiles: 5 }));
    expect(f.detail).toEndWith("; 5 file(s) with uncommitted changes in the checkout");
    expect(f.action).toBe("Commit or set aside the uncommitted changes in ~/src/build-workflow first, then pull (`git -C ~/src/build-workflow pull --ff-only origin main`)");
  });

  test("count unknown, one commit, and a failed last check", () => {
    const unknown = faults(reading(30, { behind: undefined }))[0];
    expect(unknown.title).toBe("The pipeline is running code behind origin/main");
    expect(unknown.detail).toContain("; origin's tip isn't fetched into the checkout yet, so whether it can fast-forward (rather than having diverged) is unknown");
    expect(faults(reading(30))[0].detail).not.toContain("fetched");
    expect(faults(reading(30, { behind: 1 }))[0].title).toBe("The pipeline is running code 1 commit behind origin/main");
    expect(faults(reading(30, { error: "git ls-remote failed: timeout" }))[0].detail).toContain("; the last check failed (git ls-remote failed: timeout), so this is an earlier reading");
  });

  test("a branch name the shell would expand is quoted in the command", () => {
    expect(faults(reading(30, { defaultBranch: "release/$USER" }))[0].action).toStartWith("Run `git -C ~/src/build-workflow pull --ff-only origin 'release/$USER'`");
  });

  test("nothing when current, and never alongside a self-update record (selfUpdate on)", () => {
    expect(faults(reading(30, { behindSince: undefined }))).toEqual([]);
    expect(faults(undefined)).toEqual([]);
    expect(faults(reading(30), { selfUpdate: { checkedAt: iso(T0) } })).toEqual([]);
  });

  test("faultsFrom (digest, status, doctor, overview --json) passes state.liveCheckout through, after the other faults", () => {
    const fs = faultsFrom({ at: iso(T0 - MIN) }, { liveCheckout: reading(30), quotaUnknownSince: iso(T0 - 2 * HOUR) }, [], T0);
    expect(fs.map((f) => f.kind)).toEqual(["quota-unknown", "live-checkout-behind"]);
  });
});

describe("describeLiveCheckout (doctor's note)", () => {
  test("nothing while current; ok under 24h; warn from 24h", () => {
    const lc = (h: number | null): LiveCheckoutState => ({ checkedAt: iso(T0), path: PATH, defaultBranch: "main", behind: 3, ...(h === null ? {} : { behindSince: iso(T0 - h * HOUR) }) });
    expect(describeLiveCheckout(lc(null), T0)).toBeNull();
    expect(describeLiveCheckout(undefined, T0)).toBeNull();
    expect(describeLiveCheckout(lc(2), T0)).toEqual({ status: "ok", note: "3 commits behind origin/main since 2026-12-05 06:00 UTC" });
    expect(describeLiveCheckout(lc(24), T0)!.status).toBe("warn");
  });
});
