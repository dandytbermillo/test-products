/* eslint-disable camelcase */

exports.shorthands = undefined;

exports.up = (pgm) => {
  pgm.createExtension("pgcrypto", { ifNotExists: true });

  pgm.createTable("product_experiments", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    product_name: { type: "text", notNull: true },
    sku: { type: "text", notNull: true },
    category: { type: "text", notNull: true, default: "" },
    salesperson: { type: "text", notNull: true, default: "" },
    customer_segment: { type: "text", notNull: true, default: "" },
    channel: { type: "text", notNull: true, default: "" },
    test_period_start: { type: "date", notNull: true },
    test_period_end: { type: "date", notNull: true },
    price: { type: "numeric(12,2)", notNull: true, default: 0 },
    unit_cost: { type: "numeric(12,2)", notNull: true, default: 0 },
    admin_notes: { type: "text", notNull: true, default: "" },
    input_mode: {
      type: "text",
      notNull: true,
      default: "manualSummary",
      check: "input_mode in ('manualSummary', 'dailyRollup')",
    },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  pgm.createIndex("product_experiments", ["test_period_start", "test_period_end"]);
  pgm.createIndex("product_experiments", "input_mode");
};

exports.down = (pgm) => {
  pgm.dropTable("product_experiments");
};
