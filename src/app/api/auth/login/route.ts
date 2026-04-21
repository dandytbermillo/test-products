import { NextResponse } from "next/server";
import { getCallerIp } from "@/lib/auth/ip";
import { clearFailures, isLockedOut, recordFailure } from "@/lib/auth/lockout";
import { verifyPassword } from "@/lib/auth/password";
import {
  readRawTokenFromCookies,
  rotateSessionForUser,
  writeSessionCookie,
} from "@/lib/auth/sessions";
import { getUserByUsername, normalizeUsername } from "@/lib/db/users";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

// Single response shape for all failure modes: generic 401. Do not leak
// whether the username exists, whether the account is locked, or whether
// the password was wrong. All of those collapse into the same output.
function genericInvalid(): Response {
  return NextResponse.json(
    { error: "invalid username or password" },
    { status: 401, headers: NO_STORE_HEADERS },
  );
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid JSON body" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json(
      { error: "body must be a JSON object" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const b = body as Record<string, unknown>;

  const rawUsername = typeof b.username === "string" ? b.username : "";
  const password = typeof b.password === "string" ? b.password : "";
  if (!rawUsername || !password) {
    return genericInvalid();
  }

  const username = normalizeUsername(rawUsername);
  const ip = getCallerIp(req);

  if (await isLockedOut(username, ip)) {
    return genericInvalid();
  }

  const user = await getUserByUsername(username);
  if (!user) {
    await recordFailure(username, ip);
    return genericInvalid();
  }
  if (!user.isActive) {
    await recordFailure(username, ip);
    return genericInvalid();
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    await recordFailure(username, ip);
    return genericInvalid();
  }

  await clearFailures(username, ip);

  const existingRawToken = await readRawTokenFromCookies();
  const { rawToken, expiresAt } = await rotateSessionForUser(existingRawToken, user.id);
  await writeSessionCookie(rawToken, expiresAt);

  return NextResponse.json(
    {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
      },
    },
    { headers: NO_STORE_HEADERS },
  );
}
