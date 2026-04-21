import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Pinned scrypt parameters. If you change any of these, existing stored
// hashes become unverifiable. The same constants are duplicated in
// migrations/20260420120004_seed-admin.js; keep them in lockstep.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

// Minimum password length enforced at create/change time. The plan v1
// intentionally uses passwords (not short PINs), since short-PIN security
// requires aggressive lockout that the current rate limiter does not yet
// implement.
export const PASSWORD_MIN_LENGTH = 8;

// util.promisify(scrypt) loses the options overload, so the promise
// wrapper is hand-rolled. Using the async callback form (rather than
// scryptSync) keeps the event loop free under concurrent login load.
function deriveKey(plain: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      plain,
      salt,
      KEY_LENGTH,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, dk) => {
        if (err) reject(err);
        else resolve(dk);
      },
    );
  });
}

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const dk = await deriveKey(plain, salt);
  return `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString("base64")}$${dk.toString("base64")}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt") {
    return false;
  }
  const params = parts[1];
  if (params !== `N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}`) {
    // Stored hash was produced with different scrypt parameters. Could
    // happen if SCRYPT_N/R/P were ever rotated; not supported in v1.
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[2], "base64");
    expected = Buffer.from(parts[3], "base64");
  } catch {
    return false;
  }
  if (expected.length !== KEY_LENGTH) {
    return false;
  }

  const computed = await deriveKey(plain, salt);
  if (computed.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(computed, expected);
}
