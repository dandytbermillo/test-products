/* eslint-disable camelcase */

// Seed the system default thresholds so the threshold_versions table
// always has exactly one active row. The schema only enforces "at most
// one" active row; this migration completes the invariant by inserting
// the first one. Values mirror DEFAULT_THRESHOLDS in src/lib/types.ts.

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.sql(`
    INSERT INTO threshold_versions
      (minimum_offers, winner_min_close_rate, winner_min_margin_pct,
       promising_min_interest_rate, weak_max_interest_rate, weak_max_sales,
       is_active, created_by)
    VALUES (20, 0.2, 0.3, 0.3, 0.1, 1, true, 'system:migration')
    ON CONFLICT DO NOTHING
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DELETE FROM threshold_versions WHERE created_by = 'system:migration'`);
};
