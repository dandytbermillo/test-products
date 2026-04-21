import { pool } from "./pool";
import type { AppUserRole } from "./users";

// Row shape joined through app_users so callers can check role, is_active,
// and must_change_password without a second query. getSessionByTokenHash
// deliberately returns null if the linked user is inactive (decision 6 in
// the execution plan + spec lines 400-402) — this is the mechanism by
// which admin-side deactivation rejects existing sessions on their next
// authenticated request.
export interface SessionJoinedRow {
  session_id: string;
  user_id: string;
  session_token_hash: string;
  expires_at: string;
  last_seen_at: string;
  username: string;
  display_name: string;
  role: AppUserRole;
  must_change_password: boolean;
}

export interface SessionWithUser {
  sessionId: string;
  userId: string;
  expiresAt: string;
  lastSeenAt: string;
  username: string;
  displayName: string;
  role: AppUserRole;
  mustChangePassword: boolean;
}

function mapRow(r: SessionJoinedRow): SessionWithUser {
  return {
    sessionId: r.session_id,
    userId: r.user_id,
    expiresAt: r.expires_at,
    lastSeenAt: r.last_seen_at,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    mustChangePassword: r.must_change_password,
  };
}

export async function createSession(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO app_sessions (user_id, session_token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt.toISOString()],
  );
}

export async function getSessionByTokenHash(
  tokenHash: string,
): Promise<SessionWithUser | null> {
  const { rows } = await pool.query<SessionJoinedRow>(
    `SELECT s.id            AS session_id,
            s.user_id,
            s.session_token_hash,
            s.expires_at,
            s.last_seen_at,
            u.username,
            u.display_name,
            u.role,
            u.must_change_password
       FROM app_sessions s
       JOIN app_users u ON u.id = s.user_id
      WHERE s.session_token_hash = $1
        AND s.expires_at > now()
        AND u.is_active = true`,
    [tokenHash],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await pool.query("DELETE FROM app_sessions WHERE session_token_hash = $1", [tokenHash]);
}

export async function deleteSessionsForUser(userId: string): Promise<void> {
  await pool.query("DELETE FROM app_sessions WHERE user_id = $1", [userId]);
}

export async function deleteExpiredSessions(): Promise<void> {
  await pool.query("DELETE FROM app_sessions WHERE expires_at <= now()");
}

// touchSession updates last_seen_at only. It does NOT bump expires_at
// because v1 uses fixed (non-sliding) session lifetimes (decision 6).
// Retained as a no-cost hook for future sliding-session work; no current
// code path calls it.
export async function touchSession(tokenHash: string): Promise<void> {
  await pool.query(
    "UPDATE app_sessions SET last_seen_at = now() WHERE session_token_hash = $1",
    [tokenHash],
  );
}
