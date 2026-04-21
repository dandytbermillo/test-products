/* eslint-disable camelcase */

// Auth v1: application users. One row per real person who logs in.
//
// - username is the stable, normalized (trim + lowercase) login key.
// - display_name is the human-readable name written into
//   daily_observations.recorded_by as attribution on post-auth writes.
// - role gates admin-only routes (Step 2 adds /admin/users).
// - must_change_password supports admin-issued temporary passwords that a
//   worker must rotate on first login.
// - is_active is the deactivation kill-switch; getSessionByTokenHash joins
//   through this column so deactivated users' existing sessions are
//   rejected on their next authenticated request.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable("app_users", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    username: { type: "text", notNull: true, unique: true },
    display_name: { type: "text", notNull: true },
    password_hash: { type: "text", notNull: true },
    role: {
      type: "text",
      notNull: true,
      check: "role in ('worker', 'admin')",
    },
    must_change_password: { type: "boolean", notNull: true, default: false },
    is_active: { type: "boolean", notNull: true, default: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createIndex("app_users", "role");
  pgm.createIndex("app_users", "is_active");
};

exports.down = (pgm) => {
  pgm.dropTable("app_users");
};
