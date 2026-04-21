import { pool, withTx } from "./pool";

export interface TestRunRow {
  id: string;
  test_name: string;
  test_code: string;
  test_period_start: string;
  test_period_end: string;
  created_at: string;
  updated_at: string;
}

export interface TestRun {
  id: string;
  testName: string;
  testCode: string;
  testPeriodStart: string;
  testPeriodEnd: string;
  createdAt: string;
  updatedAt: string;
}

function mapRow(r: TestRunRow): TestRun {
  return {
    id: r.id,
    testName: r.test_name,
    testCode: r.test_code,
    testPeriodStart: r.test_period_start,
    testPeriodEnd: r.test_period_end,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listTestRuns(): Promise<TestRun[]> {
  const { rows } = await pool.query<TestRunRow>(
    "SELECT * FROM test_runs ORDER BY created_at DESC",
  );
  return rows.map(mapRow);
}

export async function getTestRun(id: string): Promise<TestRun | null> {
  const { rows } = await pool.query<TestRunRow>(
    "SELECT * FROM test_runs WHERE id = $1",
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export interface CreateTestRunInput {
  testName: string;
  testPeriodStart: string;
  testPeriodEnd: string;
}

// Allocate a `EXP-YYYY-MM-NNNNNN` code from the parent sequence created
// in migration 20260423120000_phase-a-test-runs. Locked per
// docs/test_run_grouping_implementation_plan.md: no new prefix, same
// format namespace as Phase 1 historical codes (the sequence was
// setval-initialized past the max existing suffix during Phase A, so
// new parent codes continue cleanly from there).
async function allocateParentTestCode(
  client: import("pg").PoolClient,
): Promise<string> {
  const { rows } = await client.query<{ seq: string; yyyymm: string }>(
    `SELECT nextval('test_runs_test_code_seq')::text AS seq,
            to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM') AS yyyymm`,
  );
  const seq = rows[0].seq.padStart(6, "0");
  return `EXP-${rows[0].yyyymm}-${seq}`;
}

export async function createTestRun(input: CreateTestRunInput): Promise<TestRun> {
  return withTx(async (client) => {
    // Defensive retry loop: if the dedicated sequence behaves correctly,
    // the inner insert runs exactly once. A 23505 against the unique
    // index only fires on manual SQL collisions; the loop bound caps
    // pathological retries.
    for (let attempt = 0; attempt < 3; attempt++) {
      const testCode = await allocateParentTestCode(client);
      try {
        const { rows } = await client.query<TestRunRow>(
          `INSERT INTO test_runs (test_name, test_code, test_period_start, test_period_end)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [input.testName, testCode, input.testPeriodStart, input.testPeriodEnd],
        );
        return mapRow(rows[0]);
      } catch (error) {
        const err = error as { code?: string; constraint?: string };
        if (err.code === "23505" && err.constraint === "test_runs_test_code_uniq") {
          continue;
        }
        throw error;
      }
    }
    throw new Error("failed to allocate unique parent testCode after retries");
  });
}

export interface UpdateTestRunInput {
  testName?: string;
  testPeriodStart?: string;
  testPeriodEnd?: string;
}

export async function updateTestRun(
  id: string,
  patch: UpdateTestRunInput,
): Promise<TestRun | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => {
    values.push(val);
    fields.push(`${col} = $${values.length}`);
  };

  if (patch.testName !== undefined) add("test_name", patch.testName);
  if (patch.testPeriodStart !== undefined) add("test_period_start", patch.testPeriodStart);
  if (patch.testPeriodEnd !== undefined) add("test_period_end", patch.testPeriodEnd);

  if (fields.length === 0) return getTestRun(id);

  fields.push(`updated_at = now()`);
  values.push(id);
  const { rows } = await pool.query<TestRunRow>(
    `UPDATE test_runs SET ${fields.join(", ")} WHERE id = $${values.length} RETURNING *`,
    values,
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function deleteTestRun(id: string): Promise<boolean> {
  // FK ON DELETE CASCADE on product_experiments.test_run_id removes
  // child experiments, and the existing CASCADE on
  // daily_observations.experiment_id removes their daily rows in turn.
  // Typed-confirmation guard lives at the route layer, not here.
  const { rowCount } = await pool.query("DELETE FROM test_runs WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}
