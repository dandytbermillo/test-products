/* eslint-disable camelcase */

// Auth v1 bootstrap: seed the first admin account.
//
// Reads BOOTSTRAP_ADMIN_PASSWORD from the environment at migration time,
// hashes it with scrypt using the same pinned parameters as
// src/lib/auth/password.ts (N=16384, r=8, p=1, 64-byte key, 16-byte salt),
// and inserts one row with username='admin', role='admin',
// must_change_password=true.
//
// The scrypt parameters and hash format are intentionally duplicated here
// rather than `require`-d from src/lib/auth/password.ts because
// node-pg-migrate runs migrations as plain CJS files and cannot load the
// TS source. If these ever diverge, verifyPassword will reject the seeded
// admin's login. Keep N, r, p, key length, salt length, and the
// `scrypt$...` serialization byte-identical between this file and
// src/lib/auth/password.ts.

const crypto = require("crypto");

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function hashPassword(plain) {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const dk = crypto.scryptSync(plain, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString("base64")}$${dk.toString("base64")}`;
}

exports.shorthands = undefined;

exports.up = (pgm) => {
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error(
      "BOOTSTRAP_ADMIN_PASSWORD must be set (min 8 chars) before running this migration. " +
        "Example: BOOTSTRAP_ADMIN_PASSWORD=changeme1 npm run db:migrate:up",
    );
  }

  const passwordHash = hashPassword(password);
  // Escape single quotes by doubling them; we control the other fields.
  const escapedHash = passwordHash.replace(/'/g, "''");

  pgm.sql(`
    INSERT INTO app_users (username, display_name, password_hash, role, must_change_password, is_active)
    VALUES ('admin', 'Admin', '${escapedHash}', 'admin', true, true)
    ON CONFLICT (username) DO NOTHING;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DELETE FROM app_users WHERE username = 'admin' AND role = 'admin';`);
};
