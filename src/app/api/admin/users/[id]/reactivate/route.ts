import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { withTx } from "@/lib/db/pool";
import type { AppUserRow } from "@/lib/db/users";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

// Reactivate a deactivated user. Flips is_active = true and clears any
// stale lockout state for the target's username so the admin action
// delivers immediate access (decision 5a of the Step 5 plan). Without
// the lockout clear, a user who hit the 5-attempt threshold before
// deactivation could still be blocked by getCallerIp lockout checks for
// up to 15 minutes after reactivation — a surprising operational
// regression the reviewer flagged. Mirrors Step 3 reset-password's
// transactional hash-update-plus-lockout-clear shape.
//
// Idempotent: reactivating an already-active user returns 200 with the
// current row. The UPDATE's SET is a no-op on is_active but advances
// updated_at; the login_attempts DELETE removes 0 rows if the account
// was not locked out. Matches the deactivate route's idempotency
// contract.
export async function PATCH(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;

  const row = await withTx<AppUserRow | null>(async (client) => {
    const { rows, rowCount } = await client.query<AppUserRow>(
      `UPDATE app_users
          SET is_active = true,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id],
    );
    if (!rowCount || rows.length === 0) {
      return null;
    }
    await client.query(
      "DELETE FROM login_attempts WHERE username = $1",
      [rows[0].username],
    );
    return rows[0];
  });

  if (!row) {
    return NextResponse.json(
      { error: "user not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      isActive: row.is_active,
      mustChangePassword: row.must_change_password,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    { headers: NO_STORE_HEADERS },
  );
}
