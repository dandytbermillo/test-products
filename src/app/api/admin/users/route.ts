import { NextResponse } from "next/server";
import { hashPassword, PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import {
  createUser,
  listUsers,
  normalizeUsername,
  type AppUser,
} from "@/lib/db/users";
import { pool } from "@/lib/db/pool";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

// Public projection — never leak password_hash over the wire.
function projectUser(u: AppUser) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

export async function GET() {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const users = await listUsers();
  return NextResponse.json(users.map(projectUser), { headers: NO_STORE_HEADERS });
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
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

  const rawUsername = typeof b.username === "string" ? b.username : "";
  const rawDisplayName = typeof b.displayName === "string" ? b.displayName : "";
  const initialPassword = typeof b.initialPassword === "string" ? b.initialPassword : "";
  const confirmInitialPassword =
    typeof b.confirmInitialPassword === "string" ? b.confirmInitialPassword : "";

  const username = rawUsername.trim();
  const displayName = rawDisplayName.trim();

  const details: string[] = [];
  if (!username) details.push("username is required");
  if (!displayName) details.push("displayName is required");
  if (initialPassword.length < PASSWORD_MIN_LENGTH) {
    details.push(`initialPassword must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
  if (initialPassword !== confirmInitialPassword) {
    details.push("initial password and confirmation do not match");
  }
  if (details.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // Friendly pre-check for duplicate normalized display_name (decision
  // 5a). Authoritative enforcement is the DB functional unique index;
  // this pre-check gives a clean 409 in the common case rather than a
  // generic constraint-violation.
  const { rows: dupRows } = await pool.query<{ exists: boolean }>(
    `SELECT 1 AS exists
       FROM app_users
      WHERE lower(btrim(display_name)) = lower(btrim($1))
      LIMIT 1`,
    [displayName],
  );
  if (dupRows.length > 0) {
    return NextResponse.json(
      { error: "display name already in use" },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  // Username pre-check for the same UX reason, using the DB-normalized
  // lookup helper.
  const { rows: existingByUsername } = await pool.query(
    "SELECT 1 FROM app_users WHERE username = $1 LIMIT 1",
    [normalizeUsername(username)],
  );
  if (existingByUsername.length > 0) {
    return NextResponse.json(
      { error: "username already exists" },
      { status: 409, headers: NO_STORE_HEADERS },
    );
  }

  const passwordHash = await hashPassword(initialPassword);

  try {
    const created = await createUser({
      username,
      displayName,
      passwordHash,
      role: "worker",
      mustChangePassword: true,
    });
    return NextResponse.json(projectUser(created), {
      status: 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    // Race-safe fallback: if the pre-checks passed but a concurrent POST
    // won the INSERT race, Postgres raises 23505 against one of the
    // unique indexes. Disambiguate by the constraint name so the 409
    // matches whichever field collided.
    const err = error as { code?: string; constraint?: string; message?: string };
    if (err.code === "23505") {
      if (err.constraint === "app_users_display_name_normalized_unique") {
        return NextResponse.json(
          { error: "display name already in use" },
          { status: 409, headers: NO_STORE_HEADERS },
        );
      }
      if (err.constraint === "app_users_username_key") {
        return NextResponse.json(
          { error: "username already exists" },
          { status: 409, headers: NO_STORE_HEADERS },
        );
      }
    }
    return NextResponse.json(
      { error: err.message ?? "create failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
