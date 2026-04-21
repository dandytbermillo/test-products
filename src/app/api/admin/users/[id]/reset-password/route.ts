import { NextResponse } from "next/server";
import { hashPassword, PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { withTx } from "@/lib/db/pool";
import type { AppUserRow } from "@/lib/db/users";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

type TxResult =
  | { kind: "not-found" }
  | { kind: "inactive" }
  | { kind: "admin-target" }
  | { kind: "ok"; row: AppUserRow };

export async function POST(
  req: Request,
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
      { error: "cannot reset your own password" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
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
  const newPassword = typeof b.newPassword === "string" ? b.newPassword : "";
  const confirmNewPassword =
    typeof b.confirmNewPassword === "string" ? b.confirmNewPassword : "";

  const details: string[] = [];
  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    details.push(`newPassword must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
  if (newPassword !== confirmNewPassword) {
    details.push("new password and confirmation do not match");
  }
  if (details.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const newHash = await hashPassword(newPassword);

  // SELECT ... FOR UPDATE locks the target row for the life of the
  // transaction so a concurrent deactivate or role change cannot
  // interleave between the classifier read and the UPDATE below. Without
  // the lock, a second admin session could flip is_active to false
  // after our SELECT sees true but before our UPDATE fires, and we
  // would reset an inactive user's password and return 200 —
  // contradicting decisions 2 and 2a in the plan.
  const result = await withTx<TxResult>(async (client) => {
    const { rows: targetRows } = await client.query<{
      username: string;
      role: "worker" | "admin";
      is_active: boolean;
    }>(
      `SELECT username, role, is_active
         FROM app_users
        WHERE id = $1
        FOR UPDATE`,
      [id],
    );
    if (targetRows.length === 0) {
      return { kind: "not-found" };
    }
    const target = targetRows[0];
    if (!target.is_active) {
      return { kind: "inactive" };
    }
    if (target.role === "admin") {
      return { kind: "admin-target" };
    }

    const { rows: updated } = await client.query<AppUserRow>(
      `UPDATE app_users
          SET password_hash = $2,
              must_change_password = true,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [id, newHash],
    );

    await client.query("DELETE FROM app_sessions WHERE user_id = $1", [id]);

    // Clear any lockout state for this username across all IPs (per
    // decision 5a). Without this, a worker who hit the 5-attempt
    // lockout on their usual IP would still be blocked by the lockout
    // check in the login route until the 15-minute window expired,
    // defeating the point of immediate admin recovery.
    await client.query("DELETE FROM login_attempts WHERE username = $1", [
      target.username,
    ]);

    return { kind: "ok", row: updated[0] };
  });

  if (result.kind === "not-found") {
    return NextResponse.json(
      { error: "user not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  if (result.kind === "inactive") {
    return NextResponse.json(
      { error: "cannot reset password for inactive user" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  if (result.kind === "admin-target") {
    return NextResponse.json(
      { error: "cannot reset password for admin accounts" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const row = result.row;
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
