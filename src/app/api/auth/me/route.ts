import { NextResponse } from "next/server";
import { readSessionFromRequest } from "@/lib/auth/sessions";

export const dynamic = "force-dynamic";

// Per the plan, /api/auth/me emits Cache-Control: no-store + Pragma:
// no-cache + Vary: Cookie so the browser cannot reuse a 200 after logout,
// deactivation, or a password change (decision in Phase C auth-cache
// hardening). The server-side session check already returns null for
// those states; the no-store headers make sure the client gets to ask.
const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  Vary: "Cookie",
} as const;

export async function GET() {
  const session = await readSessionFromRequest();
  if (!session) {
    return NextResponse.json(
      { error: "unauthenticated" },
      { status: 401, headers: NO_CACHE_HEADERS },
    );
  }
  return NextResponse.json(
    {
      user: {
        id: session.userId,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
        mustChangePassword: session.mustChangePassword,
      },
    },
    { headers: NO_CACHE_HEADERS },
  );
}
