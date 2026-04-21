/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable("threshold_versions", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    minimum_offers: { type: "integer", notNull: true },
    winner_min_close_rate: { type: "numeric(5,4)", notNull: true },
    winner_min_margin_pct: { type: "numeric(5,4)", notNull: true },
    promising_min_interest_rate: { type: "numeric(5,4)", notNull: true },
    weak_max_interest_rate: { type: "numeric(5,4)", notNull: true },
    weak_max_sales: { type: "integer", notNull: true },
    is_active: { type: "boolean", notNull: true, default: false },
    created_by: { type: "text", notNull: true, default: "" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  // Exactly one active row at a time. A partial unique index enforces that:
  // saving a new threshold set means deactivating the old active row in the
  // same transaction and inserting the new one with is_active = true.
  pgm.createIndex("threshold_versions", "is_active", {
    unique: true,
    where: "is_active = true",
    name: "threshold_versions_one_active",
  });
};

exports.down = (pgm) => {
  pgm.dropTable("threshold_versions");
};
