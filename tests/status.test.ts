import { describe, expect, test } from "bun:test";
import type { Attention } from "../src/attention";
import { faultsFrom, PUMP_STALE_MINUTES, type PipelineFault } from "../src/faults";
import { localSignals, signalLines, tickLine } from "../src/status";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const fault = (kind: PipelineFault["kind"], title: string, action: string): PipelineFault => ({ kind, title, action, detail: "d" });

describe("agentctl status: last tick", () => {
  test("a fresh tick prints exactly what it printed before", () => {
    const s = { at: minsAgo(5), decision: "launched 1 job" };
    expect(tickLine(s, faultsFrom(s, {}, [], NOW))).toBe(`last tick ${s.at}: launched 1 job`);
    expect(tickLine({}, [])).toBe("last tick never: -");
  });

  test("a tick older than PUMP_STALE_MINUTES is marked stale", () => {
    const fresh = { at: minsAgo(PUMP_STALE_MINUTES), decision: "idle" };
    expect(tickLine(fresh, faultsFrom(fresh, {}, [], NOW))).toBe(`last tick ${fresh.at}: idle`);
    const stale = { at: minsAgo(PUMP_STALE_MINUTES + 1), decision: "idle" };
    expect(tickLine(stale, faultsFrom(stale, {}, [], NOW))).toBe(`last tick ${stale.at} (STALE: the pump isn't ticking): idle`);
  });

  test("no status.json: `never`, unmarked (the faults section says it)", () => {
    expect(tickLine({}, faultsFrom({}, {}, [], NOW))).toBe("last tick never: -");
  });
});

describe("agentctl status: faults and holds", () => {
  test("none: no extra lines", () => {
    expect(signalLines([], [])).toEqual([]);
  });

  test("faults and holds: a section each, one line per item (title — action)", () => {
    const holds: Attention[] = [{ kind: "local-checkout", repo: "octo/app", title: "Local checkout out of sync with origin", action: "Reconcile it" }];
    expect(signalLines([fault("pump-not-ticking", "The pump isn't ticking", "Check the timer")], holds)).toEqual([
      "faults:",
      "  The pump isn't ticking — Check the timer",
      "on hold:",
      "  octo/app: Local checkout out of sync with origin — Reconcile it",
    ]);
    expect(signalLines([], holds)[0]).toBe("on hold:");
  });

  test("localSignals: the digest's faults without self-update, and the local holds", () => {
    const SHA = "b".repeat(40);
    const { faults, holds } = localSignals({
      status: { at: minsAgo(45) },
      state: {
        selfUpdate: { target: SHA, since: minsAgo(30), failed: { target: SHA, from: "a".repeat(40), step: "bun test", at: minsAgo(30) } } as any,
        repos: { "octo/app": { localSync: { status: "diverged", detail: "d", at: minsAgo(10) } }, "octo/skip": { localSync: { status: "error", detail: "e", at: minsAgo(10) } } },
      },
      jobs: [],
      ciBlocked: { "octo/ci": { lastSeen: minsAgo(60) }, "octo/old": { lastSeen: minsAgo(5 * 24 * 60) } },
      now: NOW,
      excluded: (r) => r === "octo/skip",
    });
    expect(faults.map((f) => f.kind)).toEqual(["pump-not-ticking"]);
    expect(holds.map((a) => `${a.kind} ${a.repo}`)).toEqual(["local-checkout octo/app", "ci-blocked octo/ci"]);
  });
});
