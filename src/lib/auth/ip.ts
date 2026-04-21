// Resolves the caller IP for lockout bucketing. See decision 4 in
// docs/worker_login_auth_implementation_plan.md (Step 1 execution plan):
// TRUST_PROXY_HEADERS=true takes the rightmost x-forwarded-for entry,
// otherwise prefer x-real-ip, otherwise fall back to the sentinel
// 'unknown' (which buckets all proxy-less callers together — acceptable
// for an internal v1; the per-username axis remains the real defense).
//
// The rightmost-entry rule assumes exactly one trusted proxy in front of
// the app. If the deployment later adds multiple trusted hops (CDN → LB →
// Next.js), replace .pop() with a count-from-right policy.

export function getCallerIp(req: Request): string {
  if (process.env.TRUST_PROXY_HEADERS === "true") {
    // Trusted-proxy mode: rightmost x-forwarded-for is the only accepted
    // source. Do NOT fall through to x-real-ip if XFF is missing — a
    // misconfigured proxy that stopped appending XFF must not silently
    // revert to an attacker-controllable header. Return 'unknown'
    // instead; per-username lockout still protects the account.
    const xff = req.headers.get("x-forwarded-for");
    if (!xff) return "unknown";
    const last = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .pop();
    return last ?? "unknown";
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}
