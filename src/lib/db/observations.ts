import { pool, withTx } from "./pool";

export interface DailyObservationRow {
  id: string;
  experiment_id: string;
  observation_date: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  units_sold: number;
  worker_notes: string;
  recorded_by: string;
  recorded_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyObservation {
  id: string;
  experimentId: string;
  observationDate: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
  workerNotes: string;
  recordedBy: string;
  recordedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

function mapRow(r: DailyObservationRow): DailyObservation {
  return {
    id: r.id,
    experimentId: r.experiment_id,
    observationDate: r.observation_date,
    offers: r.offers,
    interested: r.interested,
    quotes: r.quotes,
    sales: r.sales,
    unitsSold: r.units_sold,
    workerNotes: r.worker_notes,
    recordedBy: r.recorded_by,
    recordedByUserId: r.recorded_by_user_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// listByDate returns every observation for the date that belongs to the
// calling user, PLUS any pre-auth legacy rows (recorded_by_user_id IS
// NULL) whose normalized recorded_by text matches the caller's normalized
// display name. This is the compound rule from decision 2 of the
// execution plan:
//   - new authenticated rows scoped strictly by user_id
//   - legacy rows visible via lower(btrim(...)) on both sides so variants
//     like 'maya', 'Maya', 'MAYA', ' Maya ' all match the same user
//
// The display_name fallback is necessary because the source data is
// inconsistent free text; exact equality would re-hide most legacy rows.
// The fallback clause goes inert once all rows have been authored under
// auth and the user runs promote-with-collapse via upsertObservation (see
// decision 10).
export async function listByDate(
  date: string,
  userId: string,
  displayName: string,
): Promise<DailyObservation[]> {
  const { rows } = await pool.query<DailyObservationRow>(
    `SELECT *
       FROM daily_observations
      WHERE observation_date = $1
        AND (
          recorded_by_user_id = $2
          OR (
            recorded_by_user_id IS NULL
            AND lower(btrim(recorded_by)) = lower(btrim($3))
          )
        )
      ORDER BY experiment_id`,
    [date, userId, displayName],
  );
  return rows.map(mapRow);
}

// Unscoped per-experiment listing. Not currently wired to any route in
// Step 1; if a future caller is added, decide then whether it also needs
// the compound compatibility filter.
export async function listByExperiment(experimentId: string): Promise<DailyObservation[]> {
  const { rows } = await pool.query<DailyObservationRow>(
    "SELECT * FROM daily_observations WHERE experiment_id = $1 ORDER BY observation_date",
    [experimentId],
  );
  return rows.map(mapRow);
}

export async function getObservation(id: string): Promise<DailyObservation | null> {
  const { rows } = await pool.query<DailyObservationRow>(
    "SELECT * FROM daily_observations WHERE id = $1",
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export interface UpsertObservationInput {
  experimentId: string;
  observationDate: string;
  recordedBy: string;
  recordedByUserId: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
  workerNotes?: string;
}

// PATCH-only input. Does not carry recordedBy or recordedByUserId because
// PATCH must not rewrite attribution (spec lines 496-506). If the route
// handler passes a merged object with those fields, they are structurally
// unable to reach the UPDATE statement below.
export interface UpdateObservationInput {
  experimentId: string;
  observationDate: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
  workerNotes?: string;
}

// upsertObservation implements the transactional promote-with-collapse
// then upsert sequence from decision 10 of the execution plan. Goal: a
// worker's first authenticated save for a given (experiment, date) adopts
// any matching legacy NULL-user-id row (promotion), deletes any same-slot
// variant legacy rows (collapse), and falls back to the normal upsert
// when no legacy match exists. Runs inside withTx() so the SELECT FOR
// UPDATE lock prevents concurrent saves from racing.
//
// Postgres UPDATE does not accept ORDER BY / LIMIT directly; the valid
// equivalent is SELECT ... FOR UPDATE → UPDATE WHERE id = $canonicalId →
// DELETE WHERE id = ANY($otherIds).
export async function upsertObservation(input: UpsertObservationInput): Promise<DailyObservation> {
  const { rows: expRows } = await pool.query<{
    test_period_start: string;
    test_period_end: string;
  }>(
    "SELECT test_period_start, test_period_end FROM product_experiments WHERE id = $1",
    [input.experimentId],
  );
  if (expRows.length === 0) {
    throw new Error(`experiment ${input.experimentId} not found`);
  }
  const { test_period_start: start, test_period_end: end } = expRows[0];
  if (input.observationDate < start || input.observationDate > end) {
    throw new Error(
      `observation_date ${input.observationDate} is outside experiment test window (${start} to ${end})`,
    );
  }

  return withTx(async (client) => {
    // Step 1: lock all legacy rows for this slot whose normalized text
    // attribution matches the caller's display name.
    const { rows: legacyIds } = await client.query<{ id: string }>(
      `SELECT id
         FROM daily_observations
        WHERE experiment_id = $1
          AND observation_date = $2
          AND recorded_by_user_id IS NULL
          AND lower(btrim(recorded_by)) = lower(btrim($3))
        ORDER BY created_at, id
        FOR UPDATE`,
      [input.experimentId, input.observationDate, input.recordedBy],
    );

    if (legacyIds.length >= 1) {
      // Step 2a: promote the deterministic canonical legacy row into the
      // authenticated identity with the incoming field values.
      const canonicalId = legacyIds[0].id;
      const { rows: promoted } = await client.query<DailyObservationRow>(
        `UPDATE daily_observations
            SET recorded_by_user_id = $1,
                recorded_by = $2,
                offers = $3,
                interested = $4,
                quotes = $5,
                sales = $6,
                units_sold = $7,
                worker_notes = $8,
                updated_at = now()
          WHERE id = $9
          RETURNING *`,
        [
          input.recordedByUserId,
          input.recordedBy,
          input.offers,
          input.interested,
          input.quotes,
          input.sales,
          input.unitsSold,
          input.workerNotes ?? "",
          canonicalId,
        ],
      );

      // Step 2b: collapse the remaining same-slot, same-normalized-name
      // variants. They are by definition redundant with the promoted row
      // and would otherwise ghost-count in rollups / double-list in the
      // worker view.
      if (legacyIds.length > 1) {
        const otherIds = legacyIds.slice(1).map((r) => r.id);
        await client.query("DELETE FROM daily_observations WHERE id = ANY($1::uuid[])", [
          otherIds,
        ]);
      }

      return mapRow(promoted[0]);
    }

    // Step 3: no matching legacy rows — standard authenticated upsert.
    const { rows } = await client.query<DailyObservationRow>(
      `INSERT INTO daily_observations
         (experiment_id, observation_date, offers, interested, quotes, sales, units_sold, worker_notes, recorded_by, recorded_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (experiment_id, observation_date, recorded_by_user_id)
       DO UPDATE SET
         offers = EXCLUDED.offers,
         interested = EXCLUDED.interested,
         quotes = EXCLUDED.quotes,
         sales = EXCLUDED.sales,
         units_sold = EXCLUDED.units_sold,
         worker_notes = EXCLUDED.worker_notes,
         updated_at = now()
       RETURNING *`,
      [
        input.experimentId,
        input.observationDate,
        input.offers,
        input.interested,
        input.quotes,
        input.sales,
        input.unitsSold,
        input.workerNotes ?? "",
        input.recordedBy,
        input.recordedByUserId,
      ],
    );
    return mapRow(rows[0]);
  });
}

// updateObservation applies a PATCH to an existing row. Deliberately does
// not accept or write recorded_by or recorded_by_user_id: attribution is
// set on create (including legacy-row promotion) and never mutated on
// update. Ownership enforcement lives in the route handler.
export async function updateObservation(
  id: string,
  input: UpdateObservationInput,
): Promise<DailyObservation | null> {
  const { rows: expRows } = await pool.query<{
    test_period_start: string;
    test_period_end: string;
  }>(
    "SELECT test_period_start, test_period_end FROM product_experiments WHERE id = $1",
    [input.experimentId],
  );
  if (expRows.length === 0) {
    throw new Error(`experiment ${input.experimentId} not found`);
  }
  const { test_period_start: start, test_period_end: end } = expRows[0];
  if (input.observationDate < start || input.observationDate > end) {
    throw new Error(
      `observation_date ${input.observationDate} is outside experiment test window (${start} to ${end})`,
    );
  }

  const { rows } = await pool.query<DailyObservationRow>(
    `UPDATE daily_observations
        SET experiment_id = $1,
            observation_date = $2,
            offers = $3,
            interested = $4,
            quotes = $5,
            sales = $6,
            units_sold = $7,
            worker_notes = $8,
            updated_at = now()
      WHERE id = $9
      RETURNING *`,
    [
      input.experimentId,
      input.observationDate,
      input.offers,
      input.interested,
      input.quotes,
      input.sales,
      input.unitsSold,
      input.workerNotes ?? "",
      id,
    ],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function deleteObservation(id: string): Promise<boolean> {
  const { rowCount } = await pool.query("DELETE FROM daily_observations WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}

export interface ExperimentRollup {
  experimentId: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
}

// Sum daily_observations per experiment. Used by the Analyzer / Dashboard
// to derive ProductRecord totals for rollup-backed experiments.
//
// Defensive rule: only observations whose observation_date falls inside the
// experiment's test_period_start/test_period_end window are counted. A stray
// out-of-window observation (e.g. an accidental date entry after the test
// closed) would otherwise inflate admin totals. The DB layer enforces this at
// the read path so UI mistakes and direct inserts both stay contained.
export async function getRollups(experimentIds?: string[]): Promise<ExperimentRollup[]> {
  const params: unknown[] = [];
  let extra = "";
  if (experimentIds && experimentIds.length > 0) {
    params.push(experimentIds);
    extra = `AND o.experiment_id = ANY($1::uuid[])`;
  }
  const { rows } = await pool.query<{
    experiment_id: string;
    offers: string;
    interested: string;
    quotes: string;
    sales: string;
    units_sold: string;
  }>(
    `SELECT o.experiment_id,
            COALESCE(SUM(o.offers), 0)::text     AS offers,
            COALESCE(SUM(o.interested), 0)::text AS interested,
            COALESCE(SUM(o.quotes), 0)::text     AS quotes,
            COALESCE(SUM(o.sales), 0)::text      AS sales,
            COALESCE(SUM(o.units_sold), 0)::text AS units_sold
       FROM daily_observations o
       JOIN product_experiments e ON o.experiment_id = e.id
      WHERE o.observation_date BETWEEN e.test_period_start AND e.test_period_end
        ${extra}
      GROUP BY o.experiment_id`,
    params,
  );
  return rows.map((r) => ({
    experimentId: r.experiment_id,
    offers: Number(r.offers),
    interested: Number(r.interested),
    quotes: Number(r.quotes),
    sales: Number(r.sales),
    unitsSold: Number(r.units_sold),
  }));
}
