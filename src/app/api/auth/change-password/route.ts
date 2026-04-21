import { NextResponse } from "next/server";
import { hashPassword, PASSWORD_MIN_LENGTH, verifyPassword } from "@/lib/auth/password";
import { AuthError, requireUser } from "@/lib/auth/require-user";
import {
  readRawTokenFromCookies,
  rotateSessionForUser,
  writeSessionCookie,
} from "@/lib/auth/sessions";
import {
  clearMustChangePassword,
  getUserById,
  updatePasswordHash,
} from "@/lib/db/users";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(req: Request) {
  let session;
  try {
    session = await requireUser();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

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
  const currentPassword = typeof b.currentPassword === "string" ? b.currentPassword : "";
  const newPassword = typeof b.newPassword === "string" ? b.newPassword : "";

  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    return NextResponse.json(
      { error: `new password must be at least ${PASSWORD_MIN_LENGTH} characters` },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // Re-fetch the user to read the current password_hash. The session-
  // joined row has display_name and role but not the hash.
  const user = await getUserById(session.userId);
  if (!user) {
    // Session referenced a user that no longer exists. Treat as auth
    // failure.
    return NextResponse.json(
      { error: "unauthenticated" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const ok = await verifyPassword(currentPassword, user.passwordHash);
  if (!ok) {
    // 400, not 401. The session is valid — the user's session cookie is
    // fine — they just typed the wrong current-password value. Using 401
    // here conflates it with "no session" and causes the client to
    // redirect to /login instead of showing the inline error the UX
    // requires. 401 stays reserved for actual session failures above.
    return NextResponse.json(
      { error: "current password is incorrect" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const newHash = await hashPassword(newPassword);
  await updatePasswordHash(user.id, newHash);
  await clearMustChangePassword(user.id);

  // Rotate the session. An attacker who observed the old cookie should not
  // be able to continue the post-change session.
  const existingRawToken = await readRawTokenFromCookies();
  const { rawToken, expiresAt } = await rotateSessionForUser(existingRawToken, user.id);
  await writeSessionCookie(rawToken, expiresAt);

  return new NextResponse(null, {
    status: 204,
    headers: NO_STORE_HEADERS,
  });
}
