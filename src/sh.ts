import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PATHS } from "./config";

export type Result = { code: number; stdout: string; stderr: string };

export function run(cmd: string[], opts: { cwd?: string; input?: string; timeoutMs?: number } = {}): Result {
  const p = Bun.spawnSync(cmd, {
    cwd: opts.cwd,
    stdin: opts.input !== undefined ? Buffer.from(opts.input) : "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: opts.timeoutMs,
  });
  return { code: p.exitCode ?? 124, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}

export function runOk(cmd: string[], opts: { cwd?: string; input?: string; timeoutMs?: number } = {}): string {
  const r = run(cmd, opts);
  if (r.code !== 0) throw new Error(`${cmd.join(" ")} failed (${r.code}): ${(r.stderr || r.stdout).trim()}`);
  return r.stdout;
}

export function log(msg: string) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.error(line);
  try {
    mkdirSync(PATHS.logs, { recursive: true });
    appendFileSync(join(PATHS.logs, "pump.log"), line + "\n");
  } catch {}
}

export function memAvailableMb(): number {
  const text = require("node:fs").readFileSync("/proc/meminfo", "utf8") as string;
  const m = text.match(/^MemAvailable:\s+(\d+) kB/m);
  return m ? Math.round(Number(m[1]) / 1024) : 0;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ProcInfo = { pid: number; ppid: number; pgrp: number; zombie: boolean };

/** Every process, from /proc (Linux). */
function procTable(): ProcInfo[] {
  const out: ProcInfo[] = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8");
      // "pid (comm) state ppid pgrp …"; comm may hold spaces or parentheses, so read after its last ")".
      const [state, ppid, pgrp] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      out.push({ pid: Number(d), ppid: Number(ppid), pgrp: Number(pgrp), zombie: state === "Z" || state === "X" });
    } catch {}
  }
  return out;
}

/** Every process descending from `pid`, found before any of them is signalled. */
function descendants(pid: number, table = procTable()): number[] {
  const kids = new Map<number, number[]>();
  for (const p of table) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p.pid]);
  const out: number[] = [];
  for (const stack = [pid]; stack.length; ) for (const c of kids.get(stack.pop()!) ?? []) out.push(c), stack.push(c);
  return out;
}

/** Signal `pid` and everything under it, whatever process group each one put itself in. */
export function killTree(pid: number, signal: NodeJS.Signals) {
  for (const p of [pid, ...descendants(pid)]) {
    try {
      process.kill(p, signal);
    } catch {}
  }
}

/** The live (not zombie) processes in process group `pid` or under `pid`, `pid` itself left out. */
export function groupAndTree(pid: number): number[] {
  const table = procTable();
  const under = new Set(descendants(pid, table));
  return table.filter((p) => p.pid !== pid && !p.zombie && (p.pgrp === pid || under.has(p.pid))).map((p) => p.pid);
}
