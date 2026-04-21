/* eslint-disable camelcase */

// Step 2 decision 5a: enforce uniqueness of normalized display_name across
// app_users so admin-managed worker creation cannot introduce new
// collisions on demand. The normalization (lower + btrim) matches the
// compound legacy-visibility filter in listByDate, so write-boundary and
// read-boundary rules share one vocabulary.
//
// Postgres functional unique indexes support this directly with a single
// expression.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    CREATE UNIQUE INDEX app_users_display_name_normalized_unique
      ON app_users (lower(btrim(display_name)));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS app_users_display_name_normalized_unique;`);
};
