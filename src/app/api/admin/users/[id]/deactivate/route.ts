import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { withTx } from "@/lib/db/pool";
import type { AppUserRow } from "@/lib/db/users";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function PATCH(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let session;
  try {
    session = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  if (id === session.userId) {
    return NextResponse.json(
      { error: "cannot deactivate your own account" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // Idempotent: deactivating an already-inactive user returns 200, not
  // 409. Matches REST delete-like conventions and keeps clients simple.
  // The transaction guarantees the is_active flip and the session DELETE
  // are atomic from the perspective of any concurrent reader.
  const result = await withTx(async (client) => {
    const { rows, rowCount } = await client.query<AppUserRow>(
      `UPDATE app_users
          SET is_active = false,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id],
    );
    if (!rowCount || rows.length === 0) {
      return null;
    }
    await client.query(
      "DELETE FROM app_sessions WHERE user_id = $1",
      [id],
    );
    return rows[0];
  });

  if (!result) {
    return NextResponse.json(
      { error: "user not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      id: result.id,
      username: result.username,
      displayName: result.display_name,
      role: result.role,
      isActive: result.is_active,
      mustChangePassword: result.must_change_password,
      createdAt: result.created_at,
      updatedAt: result.updated_at,
    },
    { headers: NO_STORE_HEADERS },
  );
}
