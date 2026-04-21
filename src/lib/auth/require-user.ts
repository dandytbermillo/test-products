import { NextResponse } from "next/server";
import { readSessionFromRequest } from "./sessions";
import type { SessionWithUser } from "@/lib/db/sessions";

// requireUser throws a Response (401) when no valid session is present.
// Route handlers call it at the top of the handler and either catch the
// Response and return it, or let the `AuthError` sentinel propagate if
// they prefer a central try/catch pattern.
//
// Usage pattern (per-handler try/catch):
//   try {
//     const user = await requireUser();
//     ...
//   } catch (err) {
//     if (err instanceof AuthError) return err.response;
//     throw err;
//   }

export class AuthError extends Error {
  constructor(public readonly response: Response) {
    super("auth failed");
  }
}

function unauthorizedResponse(): Response {
  return NextResponse.json(
    { error: "unauthenticated" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export async function requireUser(): Promise<SessionWithUser> {
  const session = await readSessionFromRequest();
  if (!session) {
    throw new AuthError(unauthorizedResponse());
  }
  return session;
}
