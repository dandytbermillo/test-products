import { NextResponse } from "next/server";
import { AuthError, requireUser } from "./require-user";
import type { SessionWithUser } from "@/lib/db/sessions";

// requireAdmin is the same contract as requireUser, but additionally
// requires role = 'admin'. Step 1 has no admin-only surface that calls
// this yet (Step 2 adds /admin/users), but the helper is defined here so
// both the auth foundation and any future admin route share one
// implementation.

export async function requireAdmin(): Promise<SessionWithUser> {
  const session = await requireUser();
  if (session.role !== "admin") {
    throw new AuthError(
      NextResponse.json(
        { error: "forbidden" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
  // Block admins on a bootstrap/temp password from taking privileged
  // actions until they rotate. 428 Precondition Required lets UI
  // clients distinguish this from 403 and route the user to
  // /change-password instead of showing a forbidden-error page. The
  // /change-password route itself doesn't call requireAdmin, so
  // rotating remains possible.
  if (session.mustChangePassword) {
    throw new AuthError(
      NextResponse.json(
        { error: "password change required" },
        { status: 428, headers: { "Cache-Control": "no-store" } },
      ),
    );
  }
  return session;
}
