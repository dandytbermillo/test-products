import { pool, withTx } from "./pool";

export type InputMode = "manualSummary" | "dailyRollup";

export interface ProductExperimentRow {
  id: string;
  test_name: string;
  test_code: string;
  product_name: string;
  sku: string;
  category: string;
  salesperson: string;
  customer_segment: string;
  channel: string;
  test_period_start: string;
  test_period_end: string;
  price: string;
  unit_cost: string;
  admin_notes: string;
  input_mode: InputMode;
  created_at: string;
  updated_at: string;
}

export interface ProductExperiment {
  id: string;
  testName: string;
  testCode: string;
  productName: string;
  sku: string;
  category: string;
  salesperson: string;
  customerSegment: string;
  channel: string;
  testPeriodStart: string;
  testPeriodEnd: string;
  price: number;
  unitCost: number;
  adminNotes: string;
  inputMode: InputMode;
  createdAt: string;
  updatedAt: string;
}

function mapRow(r: ProductExperimentRow): ProductExperiment {
  return {
    id: r.id,
    testName: r.test_name,
    testCode: r.test_code,
    productName: r.product_name,
    sku: r.sku,
    category: r.category,
    salesperson: r.salesperson,
    customerSegment: r.customer_segment,
    channel: r.channel,
    testPeriodStart: r.test_period_start,
    testPeriodEnd: r.test_period_end,
    price: Number(r.price),
    unitCost: Number(r.unit_cost),
    adminNotes: r.admin_notes,
    inputMode: r.input_mode,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listExperiments(): Promise<ProductExperiment[]> {
  const { rows } = await pool.query<ProductExperimentRow>(
    "SELECT * FROM product_experiments ORDER BY created_at DESC",
  );
  return rows.map(mapRow);
}

export async function listActiveExperiments(date: string): Promise<ProductExperiment[]> {
  const { rows } = await pool.query<ProductExperimentRow>(
    `SELECT * FROM product_experiments
     WHERE test_period_start <= $1 AND test_period_end >= $1
     ORDER BY product_name`,
    [date],
  );
  return rows.map(mapRow);
}

export async function getExperiment(id: string): Promise<ProductExperiment | null> {
  const { rows } = await pool.query<ProductExperimentRow>(
    "SELECT * FROM product_experiments WHERE id = $1",
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export interface CreateExperimentInput {
  testName: string;
  productName: string;
  sku: string;
  category?: string;
  salesperson?: string;
  customerSegment?: string;
  channel?: string;
  testPeriodStart: string;
  testPeriodEnd: string;
  price?: number;
  unitCost?: number;
  adminNotes?: string;
  inputMode?: InputMode;
}

// Locked per docs/worker_daily_input_rollup_implementation_plan.md:
//   - testCode is server-generated inside the create transaction
//   - numeric suffix comes from product_experiments_test_code_seq
//     (globally sequence-backed, not reset per month)
//   - YYYY-MM segment is the create month in UTC (descriptive)
//   - DB unique index on test_code is the authoritative uniqueness
//     guard; the sequence makes collisions essentially impossible
//     under normal load, so 23505 retry is a defensive fallback, not
//     the primary allocator
//   - never accept a client-supplied testCode
async function allocateTestCode(
  client: import("pg").PoolClient,
): Promise<string> {
  const { rows } = await client.query<{ seq: string; yyyymm: string }>(
    `SELECT nextval('product_experiments_test_code_seq')::text AS seq,
            to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM') AS yyyymm`,
  );
  const seq = rows[0].seq.padStart(6, "0");
  return `EXP-${rows[0].yyyymm}-${seq}`;
}

export async function createExperiment(input: CreateExperimentInput): Promise<ProductExperiment> {
  return withTx(async (client) => {
    // Defensive loop: if the dedicated sequence behaves correctly,
    // this runs exactly once. A 23505 against the test_code unique
    // index only fires if two transactions somehow raced on the same
    // sequence value (shouldn't happen with nextval()) or a manual
    // SQL insert collided. Loop bound caps pathological retries.
    for (let attempt = 0; attempt < 3; attempt++) {
      const testCode = await allocateTestCode(client);
      try {
        const { rows } = await client.query<ProductExperimentRow>(
          `INSERT INTO product_experiments
             (test_name, test_code, product_name, sku, category, salesperson, customer_segment, channel,
              test_period_start, test_period_end, price, unit_cost, admin_notes, input_mode)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           RETURNING *`,
          [
            input.testName,
            testCode,
            input.productName,
            input.sku,
            input.category ?? "",
            input.salesperson ?? "",
            input.customerSegment ?? "",
            input.channel ?? "",
            input.testPeriodStart,
            input.testPeriodEnd,
            input.price ?? 0,
            input.unitCost ?? 0,
            input.adminNotes ?? "",
            input.inputMode ?? "manualSummary",
          ],
        );
        return mapRow(rows[0]);
      } catch (error) {
        const err = error as { code?: string; constraint?: string };
        if (err.code === "23505" && err.constraint === "product_experiments_test_code_uniq") {
          continue;
        }
        throw error;
      }
    }
    throw new Error("failed to allocate unique testCode after retries");
  });
}

// PATCH-only input. Excludes testCode (immutable in this flow) by
// construction — the admin API ignores any client-supplied testCode
// and the route rejects attempts with a 400. The DB layer therefore
// has no path to update test_code.
export interface UpdateExperimentInput {
  testName?: string;
  productName?: string;
  sku?: string;
  category?: string;
  salesperson?: string;
  customerSegment?: string;
  channel?: string;
  testPeriodStart?: string;
  testPeriodEnd?: string;
  price?: number;
  unitCost?: number;
  adminNotes?: string;
  inputMode?: InputMode;
}

export async function updateExperiment(
  id: string,
  patch: UpdateExperimentInput,
): Promise<ProductExperiment | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, val: unknown) => {
    values.push(val);
    fields.push(`${col} = $${values.length}`);
  };

  if (patch.testName !== undefined) add("test_name", patch.testName);
  if (patch.productName !== undefined) add("product_name", patch.productName);
  if (patch.sku !== undefined) add("sku", patch.sku);
  if (patch.category !== undefined) add("category", patch.category);
  if (patch.salesperson !== undefined) add("salesperson", patch.salesperson);
  if (patch.customerSegment !== undefined) add("customer_segment", patch.customerSegment);
  if (patch.channel !== undefined) add("channel", patch.channel);
  if (patch.testPeriodStart !== undefined) add("test_period_start", patch.testPeriodStart);
  if (patch.testPeriodEnd !== undefined) add("test_period_end", patch.testPeriodEnd);
  if (patch.price !== undefined) add("price", patch.price);
  if (patch.unitCost !== undefined) add("unit_cost", patch.unitCost);
  if (patch.adminNotes !== undefined) add("admin_notes", patch.adminNotes);
  if (patch.inputMode !== undefined) add("input_mode", patch.inputMode);

  if (fields.length === 0) return getExperiment(id);

  fields.push(`updated_at = now()`);
  values.push(id);
  const { rows } = await pool.query<ProductExperimentRow>(
    `UPDATE product_experiments SET ${fields.join(", ")} WHERE id = $${values.length} RETURNING *`,
    values,
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function deleteExperiment(id: string): Promise<boolean> {
  const { rowCount } = await pool.query("DELETE FROM product_experiments WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}
