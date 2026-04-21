import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import {
  createSession,
  deleteSession,
  getSessionByTokenHash,
  type SessionWithUser,
} from "@/lib/db/sessions";

// Fixed 7-day lifetime (decision 6). Cookie Max-Age and DB expires_at both
// come from this constant at session creation; neither is refreshed per
// request. touchSession in the DB layer updates last_seen_at only.
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const SESSION_COOKIE_NAME = "pea_session";

const RAW_TOKEN_BYTES = 32;

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function generateRawToken(): string {
  // base64url: URL-safe, no padding. Cookie-safe without encoding.
  return randomBytes(RAW_TOKEN_BYTES).toString("base64url");
}

function secureCookieInProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export interface CreatedSession {
  rawToken: string;
  expiresAt: Date;
}

export async function createSessionForUser(userId: string): Promise<CreatedSession> {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await createSession(userId, tokenHash, expiresAt);
  return { rawToken, expiresAt };
}

export async function destroySessionByRawToken(rawToken: string): Promise<void> {
  await deleteSession(hashToken(rawToken));
}

// Rotate session on login or password change: if the request already
// carried a session cookie we recognize, destroy that DB row first; always
// emit a freshly generated token. This prevents session-fixation concerns
// and makes "login always gives you a new session" the contract.
export async function rotateSessionForUser(
  existingRawToken: string | null,
  userId: string,
): Promise<CreatedSession> {
  if (existingRawToken) {
    await destroySessionByRawToken(existingRawToken);
  }
  return createSessionForUser(userId);
}

export async function readSessionFromRequest(): Promise<SessionWithUser | null> {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(SESSION_COOKIE_NAME);
  if (!cookie) return null;
  return getSessionByTokenHash(hashToken(cookie.value));
}

// Write the session cookie onto the current response via the Next.js
// cookies() store. Safe to call from Route Handlers; will throw if called
// during Server Component rendering.
export async function writeSessionCookie(
  rawToken: string,
  expiresAt: Date,
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookieInProduction(),
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookieInProduction(),
    path: "/",
    maxAge: 0,
  });
}

export async function readRawTokenFromCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
}
