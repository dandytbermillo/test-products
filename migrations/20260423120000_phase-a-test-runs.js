/* eslint-disable camelcase */

// Phase A of the test_runs grouping plan
// (docs/test_run_grouping_implementation_plan.md §132 onwards).
//
// This migration:
//   1. Creates the parent `test_runs` table.
//   2. Adds a dedicated sequence `test_runs_test_code_seq` that continues
//      the locked `EXP-YYYY-MM-NNNNNN` format — no new prefix, reuse of
//      the existing sequence namespace so historical Phase-1 codes
//      remain the canonical identifiers.
//   3. Adds a nullable `product_experiments.test_run_id` FK.
//   4. Backfills 1:1: one parent per existing child, copying
//      test_name / test_code / test_period_start / test_period_end /
//      created_at / updated_at from child to parent. No heuristic
//      grouping by testName string — old rows stay independent.
//   5. Verifies every child has a parent (fail-loud RAISE EXCEPTION).
//   6. Adds the parent unique index on test_code and the period index.
//   7. Initializes the new sequence with setval(max_suffix, is_called=true)
//      so next nextval returns max_suffix + 1. Fails loudly if any
//      historical test_code does not match the locked format.
//   8. Enforces NOT NULL on product_experiments.test_run_id.
//
// Phase A deliberately keeps the child identity/date columns populated
// and unchanged. Application reads continue to come from those columns
// during Phase A — the read flip lands in Phase B. Phase C drops the
// child columns once every code path reads via the parent join.

exports.shorthands = undefined;

exports.up = (pgm) => {
  // 1. Parent test_runs table.
  pgm.createTable("test_runs", {
    id: { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") },
    test_name: { type: "text", notNull: true },
    test_code: { type: "text", notNull: true },
    test_period_start: { type: "date", notNull: true },
    test_period_end: { type: "date", notNull: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });

  // 2. Dedicated parent sequence. START WITH 1 is the initial state;
  //    setval after backfill jumps it past the max existing suffix.
  pgm.sql(`CREATE SEQUENCE test_runs_test_code_seq START WITH 1;`);

  // 3. Nullable FK on children.
  pgm.addColumns("product_experiments", {
    test_run_id: {
      type: "uuid",
      references: "test_runs(id)",
      onDelete: "CASCADE",
    },
  });

  // 4. Backfill — 1:1, deterministic ordering, join on unique test_code.
  //    test_code is globally unique at migration time (Phase 1 invariant),
  //    so matching by test_code in the UPDATE step is safe and avoids
  //    per-row iteration.
  pgm.sql(`
    WITH inserted AS (
      INSERT INTO test_runs (test_name, test_code, test_period_start, test_period_end, created_at, updated_at)
      SELECT test_name, test_code, test_period_start, test_period_end, created_at, updated_at
      FROM product_experiments
      ORDER BY created_at, id
      RETURNING id, test_code
    )
    UPDATE product_experiments pe
       SET test_run_id = i.id
      FROM inserted i
     WHERE pe.test_code = i.test_code;
  `);

  // 5. Fail-loud verification.
  pgm.sql(`
    DO $verify$
    DECLARE
      child_count integer;
      parent_count integer;
      orphan_count integer;
      dup_count integer;
    BEGIN
      SELECT count(*) INTO child_count FROM product_experiments;
      SELECT count(*) INTO parent_count FROM test_runs;
      SELECT count(*) INTO orphan_count FROM product_experiments WHERE test_run_id IS NULL;
      SELECT count(*) INTO dup_count FROM (
        SELECT test_code FROM test_runs GROUP BY test_code HAVING count(*) > 1
      ) d;

      IF orphan_count > 0 THEN
        RAISE EXCEPTION 'backfill failed: % product_experiments rows have no test_run_id', orphan_count;
      END IF;
      IF child_count != parent_count THEN
        RAISE EXCEPTION 'backfill failed: child=% parent=%, should be 1:1', child_count, parent_count;
      END IF;
      IF dup_count > 0 THEN
        RAISE EXCEPTION 'backfill failed: % duplicate parent test_code', dup_count;
      END IF;
    END
    $verify$;
  `);

  // 6. Parent-side indexes (after backfill so uniqueness can be enforced).
  pgm.sql(`CREATE UNIQUE INDEX test_runs_test_code_uniq ON test_runs (test_code);`);
  pgm.sql(`CREATE INDEX test_runs_period_idx ON test_runs (test_period_start, test_period_end);`);

  // 7. Initialize sequence from max historical suffix. Locked format is
  //    EXP-YYYY-MM-NNNNNN; fail loud on any malformed row before
  //    setval(...) rather than coercing or skipping.
  pgm.sql(`
    DO $seqinit$
    DECLARE
      max_suffix bigint;
      malformed_count integer;
    BEGIN
      SELECT count(*) INTO malformed_count FROM test_runs
       WHERE test_code !~ '^EXP-\\d{4}-\\d{2}-\\d{6}$';
      IF malformed_count > 0 THEN
        RAISE EXCEPTION 'sequence init failed: % test_runs rows have malformed test_code (locked format is EXP-YYYY-MM-NNNNNN)', malformed_count;
      END IF;

      SELECT COALESCE(MAX((substring(test_code FROM '\\d{6}$'))::bigint), 0)
        INTO max_suffix
        FROM test_runs;

      -- setval(seq, N, true) makes next nextval return N+1. If there are
      -- no rows, max_suffix=0 and we leave the sequence at its default
      -- state (next nextval = 1).
      IF max_suffix > 0 THEN
        PERFORM setval('test_runs_test_code_seq', max_suffix, true);
      END IF;
    END
    $seqinit$;
  `);

  // 8. Now that every child has a parent, enforce NOT NULL on the FK.
  pgm.alterColumn("product_experiments", "test_run_id", { notNull: true });

  // Tie the new sequence to the parent column so pg_dump output and
  // eventual drops stay tidy.
  pgm.sql(`ALTER SEQUENCE test_runs_test_code_seq OWNED BY test_runs.test_code;`);
};

exports.down = (pgm) => {
  pgm.alterColumn("product_experiments", "test_run_id", { notNull: false });
  pgm.sql(`DROP INDEX IF EXISTS test_runs_period_idx;`);
  pgm.sql(`DROP INDEX IF EXISTS test_runs_test_code_uniq;`);
  pgm.dropColumns("product_experiments", ["test_run_id"]);
  pgm.dropTable("test_runs");
  // Sequence is dropped with the column via OWNED BY.
};
