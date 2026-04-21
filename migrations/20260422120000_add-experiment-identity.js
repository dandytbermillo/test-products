/* eslint-disable camelcase */

// Experiment identity Phase 1: add test_name + test_code to
// product_experiments so repeated runs of the same product are
// unambiguous across rollups, exports, and audit history.
//
// Locked per docs/worker_daily_input_rollup_implementation_plan.md:
//   - test_name is required but not globally unique (names are for
//     humans and will be reused)
//   - test_code is required, globally unique, immutable, format
//     EXP-YYYY-MM-NNNNNN with NNNNNN globally sequence-backed (not
//     reset per month — month segment is descriptive)
//   - staged migration: add nullable → backfill → NOT NULL → unique
//     index, so the deploy doesn't fail on existing rows
//   - backfilled rows use the SAME format and the SAME sequence as
//     new rows, so exports and operator training have one posture
//   - YYYY-MM for a backfilled row comes from created_at when
//     available, otherwise from the migration-execution month in UTC

exports.shorthands = undefined;

exports.up = (pgm) => {
  // 1. Nullable columns first so insertion into a populated table
  //    doesn't fail up-front.
  pgm.addColumns("product_experiments", {
    test_name: { type: "text" },
    test_code: { type: "text" },
  });

  // 2. Dedicated sequence for the NNNNNN suffix. Global, not scoped
  //    per year-month — the month segment is purely descriptive.
  //    Sequence starts at 1 (first code is ...-000001).
  pgm.sql(`CREATE SEQUENCE IF NOT EXISTS product_experiments_test_code_seq START WITH 1;`);

  // 3. Backfill existing rows deterministically. ORDER BY created_at,
  //    id ensures two runs of the migration (or a dry-run) assign
  //    codes in the same order.
  //
  //    test_name is derived from product_name + test period as a
  //    non-unique, human-readable placeholder. Admins can rename later
  //    via PATCH without touching test_code.
  //
  //    test_code uses EXP-YYYY-MM-NNNNNN where YYYY-MM comes from the
  //    row's created_at if usable, otherwise from now() in UTC. The
  //    zero-padded 6-digit suffix comes from the sequence.
  pgm.sql(`
    WITH ordered AS (
      SELECT
        id,
        COALESCE(product_name, 'experiment') AS pn,
        test_period_start,
        test_period_end,
        COALESCE(
          to_char((created_at AT TIME ZONE 'UTC')::date, 'YYYY-MM'),
          to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM')
        ) AS yyyymm,
        nextval('product_experiments_test_code_seq') AS seq
      FROM product_experiments
      ORDER BY created_at, id
      FOR UPDATE
    )
    UPDATE product_experiments pe
       SET
         test_name = COALESCE(NULLIF(btrim(pe.test_name), ''),
                              ordered.pn || ' ' || pe.test_period_start || '..' || pe.test_period_end),
         test_code = COALESCE(NULLIF(btrim(pe.test_code), ''),
                              'EXP-' || ordered.yyyymm || '-' || lpad(ordered.seq::text, 6, '0'))
      FROM ordered
     WHERE pe.id = ordered.id;
  `);

  // 4. Verify every row has a non-empty test_name and unique non-empty
  //    test_code. Fail loudly if backfill didn't cover everything, per
  //    the staged-migration safety rule in the plan.
  pgm.sql(`
    DO $verify$
    DECLARE
      missing_name integer;
      missing_code integer;
      dup_code integer;
    BEGIN
      SELECT count(*) INTO missing_name FROM product_experiments
       WHERE test_name IS NULL OR btrim(test_name) = '';
      IF missing_name > 0 THEN
        RAISE EXCEPTION 'backfill failed: % rows still missing test_name', missing_name;
      END IF;

      SELECT count(*) INTO missing_code FROM product_experiments
       WHERE test_code IS NULL OR btrim(test_code) = '';
      IF missing_code > 0 THEN
        RAISE EXCEPTION 'backfill failed: % rows still missing test_code', missing_code;
      END IF;

      SELECT count(*) INTO dup_code FROM (
        SELECT test_code FROM product_experiments
         GROUP BY test_code HAVING count(*) > 1
      ) d;
      IF dup_code > 0 THEN
        RAISE EXCEPTION 'backfill failed: % duplicate test_code values', dup_code;
      END IF;
    END
    $verify$;
  `);

  // 5. Now that every row is populated and unique, enforce NOT NULL
  //    and the unique index on test_code.
  pgm.alterColumn("product_experiments", "test_name", { notNull: true });
  pgm.alterColumn("product_experiments", "test_code", { notNull: true });
  pgm.sql(`
    CREATE UNIQUE INDEX product_experiments_test_code_uniq
      ON product_experiments (test_code);
  `);

  // Tie the sequence to the column for cleaner drops / pg_dump output.
  pgm.sql(`ALTER SEQUENCE product_experiments_test_code_seq OWNED BY product_experiments.test_code;`);
};

exports.down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS product_experiments_test_code_uniq;`);
  pgm.dropColumns("product_experiments", ["test_name", "test_code"]);
  pgm.sql(`DROP SEQUENCE IF EXISTS product_experiments_test_code_seq;`);
};
