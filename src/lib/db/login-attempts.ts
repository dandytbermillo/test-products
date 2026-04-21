import { pool } from "./pool";

// login_attempts-backed helpers for brute-force lockout. Callers pass the
// already-normalized username (trim + lowercase, decision 9) and an IP
// resolved via getCallerIp (decision 4). This module does not normalize.

export async function recordFailure(username: string, ip: string): Promise<void> {
  await pool.query(
    "INSERT INTO login_attempts (username, ip) VALUES ($1, $2)",
    [username, ip],
  );
}

export async function countRecentFailures(username: string, ip: string): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM login_attempts
      WHERE username = $1
        AND ip = $2
        AND attempted_at > now() - interval '15 minutes'`,
    [username, ip],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function clearFailures(username: string, ip: string): Promise<void> {
  await pool.query(
    "DELETE FROM login_attempts WHERE username = $1 AND ip = $2",
    [username, ip],
  );
}

// Opportunistic prune: called on each login attempt so the table does not
// accumulate stale rows indefinitely. 15 minutes matches the lockout
// window — anything older than that can never contribute to a count.
export async function pruneOld(): Promise<void> {
  await pool.query(
    "DELETE FROM login_attempts WHERE attempted_at <= now() - interval '15 minutes'",
  );
}
