import { readFileSync } from "node:fs";
import { PATHS, type Config } from "./config";

/** CLIProxyAPI's client API key from the secrets folder, or null when it isn't there. */
export function readProxyKey(path = PATHS.cliproxyKey): string | null {
  try {
    return readFileSync(path, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * Why CLIProxyAPI's key must not be sent to this URL, or null when it may be. The key goes in an Authorization
 * header, so it's only sent over https, or over plain http to a loopback address, where it never crosses the network.
 */
export function proxyUrlProblem(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "not a valid URL";
  }
  if (u.protocol === "https:") return null;
  if (u.protocol !== "http:") return `${u.protocol} isn't http or https`;
  // URL normalizes the host, so 127.1 or 0x7f000001 arrive here as 127.0.0.1, and IPv6 keeps its brackets.
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host)) return null;
  return "plain http to a host that isn't loopback would send the key unencrypted; use https";
}

export type ProxyRoute = { url: string; key: string } | { url: null; why?: string };

/**
 * Whether the Codex review goes through CLIProxyAPI: it does when review.proxyUrl is set, its key is in
 * secrets/cliproxyapi-key, and the URL is safe to send the key to. Otherwise `why` says what's missing, unless
 * review.proxyUrl is unset, and the review uses the Codex CLI's own login.
 */
export function proxyRoute(cfg: Config, key: string | null = readProxyKey()): ProxyRoute {
  const url = cfg.review.proxyUrl?.trim();
  if (!url) return { url: null };
  const problem = proxyUrlProblem(url);
  if (problem) return { url: null, why: `review.proxyUrl ${url}: ${problem}` };
  if (!key) return { url: null, why: `no CLIProxyAPI key at ${PATHS.cliproxyKey}` };
  return { url, key };
}
