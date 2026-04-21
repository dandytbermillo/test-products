import { pool } from "./pool";

export type AppUserRole = "worker" | "admin";

export interface AppUserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: AppUserRole;
  must_change_password: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AppUser {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  role: AppUserRole;
  mustChangePassword: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function mapRow(r: AppUserRow): AppUser {
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    passwordHash: r.password_hash,
    role: r.role,
    mustChangePassword: r.must_change_password,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// Username normalization is enforced at the DB layer (decision 9 in the
// execution plan). Every read and write path routes through these helpers,
// so 'Maya', 'maya', and ' maya ' resolve to the same stored row.
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export async function getUserByUsername(username: string): Promise<AppUser | null> {
  const { rows } = await pool.query<AppUserRow>(
    "SELECT * FROM app_users WHERE username = $1",
    [normalizeUsername(username)],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function getUserById(id: string): Promise<AppUser | null> {
  const { rows } = await pool.query<AppUserRow>(
    "SELECT * FROM app_users WHERE id = $1",
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export interface CreateUserInput {
  username: string;
  displayName: string;
  passwordHash: string;
  role: AppUserRole;
  mustChangePassword?: boolean;
}

export async function createUser(input: CreateUserInput): Promise<AppUser> {
  const { rows } = await pool.query<AppUserRow>(
    `INSERT INTO app_users (username, display_name, password_hash, role, must_change_password, is_active)
     VALUES ($1, $2, $3, $4, $5, true)
     RETURNING *`,
    [
      normalizeUsername(input.username),
      input.displayName,
      input.passwordHash,
      input.role,
      input.mustChangePassword ?? false,
    ],
  );
  return mapRow(rows[0]);
}

export async function listUsers(): Promise<AppUser[]> {
  const { rows } = await pool.query<AppUserRow>(
    "SELECT * FROM app_users ORDER BY created_at ASC",
  );
  return rows.map(mapRow);
}

export async function deactivateUser(id: string): Promise<AppUser | null> {
  const { rows } = await pool.query<AppUserRow>(
    `UPDATE app_users
        SET is_active = false,
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function updatePasswordHash(id: string, passwordHash: string): Promise<void> {
  await pool.query(
    `UPDATE app_users
        SET password_hash = $2,
            updated_at = now()
      WHERE id = $1`,
    [id, passwordHash],
  );
}

export async function clearMustChangePassword(id: string): Promise<void> {
  await pool.query(
    `UPDATE app_users
        SET must_change_password = false,
            updated_at = now()
      WHERE id = $1`,
    [id],
  );
}
