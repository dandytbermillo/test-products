import {
  clearFailures as dbClearFailures,
  countRecentFailures,
  pruneOld,
  recordFailure as dbRecordFailure,
} from "@/lib/db/login-attempts";

// Thin policy wrapper over src/lib/db/login-attempts.ts.
//
// Policy (decision 4 in the execution plan):
// - window: 15 minutes
// - threshold: 5 failed attempts per (normalized username, ip) bucket
// - on exceeded: next attempt rejected with a generic invalid-credentials
//   response (do not reveal lockout state)
// - on success: clear failures for that bucket
//
// Callers pre-normalize username and pass an IP from getCallerIp(req);
// neither is re-validated here.

const LOCKOUT_THRESHOLD = 5;

export async function isLockedOut(username: string, ip: string): Promise<boolean> {
  const count = await countRecentFailures(username, ip);
  return count >= LOCKOUT_THRESHOLD;
}

export async function recordFailure(username: string, ip: string): Promise<void> {
  // Opportunistic prune keeps login_attempts from growing unbounded. Doing
  // it here means every failed attempt pays for cleanup; successful
  // attempts (which call clearFailures) do not.
  await pruneOld();
  await dbRecordFailure(username, ip);
}

export async function clearFailures(username: string, ip: string): Promise<void> {
  await dbClearFailures(username, ip);
}
