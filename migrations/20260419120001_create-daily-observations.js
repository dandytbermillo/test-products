/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createTable("daily_observations", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    experiment_id: {
      type: "uuid",
      notNull: true,
      references: "product_experiments(id)",
      onDelete: "CASCADE",
    },
    observation_date: { type: "date", notNull: true },
    offers: { type: "integer", notNull: true, default: 0 },
    interested: { type: "integer", notNull: true, default: 0 },
    quotes: { type: "integer", notNull: true, default: 0 },
    sales: { type: "integer", notNull: true, default: 0 },
    units_sold: { type: "integer", notNull: true, default: 0 },
    worker_notes: { type: "text", notNull: true, default: "" },
    recorded_by: { type: "text", notNull: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  // Default uniqueness: one row per (experiment, date, operator). Allows multiple
  // operators to submit the same date for the same experiment, as the plan
  // recommends unless one person owns each product-day combination.
  pgm.createConstraint("daily_observations", "daily_observations_unique_entry", {
    unique: ["experiment_id", "observation_date", "recorded_by"],
  });

  pgm.createIndex("daily_observations", "experiment_id");
  pgm.createIndex("daily_observations", "observation_date");
};

exports.down = (pgm) => {
  pgm.dropTable("daily_observations");
};
