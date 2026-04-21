/* eslint-disable camelcase */

// Auth v1: server-side session store. DB-backed rather than stateless JWT
// because revocation is simpler and fits the Postgres-only architecture.
//
// session_token_hash is the SHA-256 of the raw cookie value; we never store
// the raw token. expires_at is fixed 7 days from creation (not sliding in
// v1 — see decision 6 in the plan). last_seen_at is an activity signal only
// and does not bump expiry.
//
// getSessionByTokenHash will JOIN this table against app_users and reject
// sessions whose linked user has is_active = false, so deactivation kicks
// existing sessions on their next authenticated request.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable("app_sessions", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    user_id: {
      type: "uuid",
      notNull: true,
      references: "app_users(id)",
      onDelete: "CASCADE",
    },
    session_token_hash: { type: "text", notNull: true, unique: true },
    expires_at: { type: "timestamptz", notNull: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    last_seen_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createIndex("app_sessions", "user_id");
  pgm.createIndex("app_sessions", "expires_at");
};

exports.down = (pgm) => {
  pgm.dropTable("app_sessions");
};
