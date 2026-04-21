/* eslint-disable camelcase */

// Auth v1: login-attempt tracker for brute-force lockout.
//
// Keyed on (username, ip, attempted_at). Counting recent failures is a
// COUNT over the last 15 min; lockout threshold is 5 failures per window.
// Pruning old rows is a DELETE WHERE attempted_at < now() - interval
// '15 minutes' called opportunistically on each login attempt so the
// table does not grow unbounded.
//
// username here is the already-normalized (trim + lowercase) form so that
// 'Maya', 'maya', and ' maya ' share a lockout bucket rather than three.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable("login_attempts", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    username: { type: "text", notNull: true },
    ip: { type: "text", notNull: true },
    attempted_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createIndex("login_attempts", ["username", "ip", { name: "attempted_at", sort: "DESC" }]);
  pgm.createIndex("login_attempts", "attempted_at");
};

exports.down = (pgm) => {
  pgm.dropTable("login_attempts");
};
