import { pool, withTx } from "./pool";

export interface ThresholdRow {
  id: string;
  minimum_offers: number;
  winner_min_close_rate: string;
  winner_min_margin_pct: string;
  promising_min_interest_rate: string;
  weak_max_interest_rate: string;
  weak_max_sales: number;
  is_active: boolean;
  created_by: string;
  created_at: string;
}

export interface ThresholdVersion {
  id: string;
  minimumOffers: number;
  winnerMinCloseRate: number;
  winnerMinMarginPct: number;
  promisingMinInterestRate: number;
  weakMaxInterestRate: number;
  weakMaxSales: number;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

function mapRow(r: ThresholdRow): ThresholdVersion {
  return {
    id: r.id,
    minimumOffers: r.minimum_offers,
    winnerMinCloseRate: Number(r.winner_min_close_rate),
    winnerMinMarginPct: Number(r.winner_min_margin_pct),
    promisingMinInterestRate: Number(r.promising_min_interest_rate),
    weakMaxInterestRate: Number(r.weak_max_interest_rate),
    weakMaxSales: r.weak_max_sales,
    isActive: r.is_active,
    createdBy: r.created_by,
    createdAt: r.created_at,
  };
}

export async function getActiveThresholds(): Promise<ThresholdVersion | null> {
  const { rows } = await pool.query<ThresholdRow>(
    "SELECT * FROM threshold_versions WHERE is_active = true LIMIT 1",
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function listThresholdVersions(): Promise<ThresholdVersion[]> {
  const { rows } = await pool.query<ThresholdRow>(
    "SELECT * FROM threshold_versions ORDER BY created_at DESC",
  );
  return rows.map(mapRow);
}

export interface CreateThresholdInput {
  minimumOffers: number;
  winnerMinCloseRate: number;
  winnerMinMarginPct: number;
  promisingMinInterestRate: number;
  weakMaxInterestRate: number;
  weakMaxSales: number;
  createdBy?: string;
}

// Insert a new threshold set and atomically promote it to the active row.
// Exactly one row is active at a time (enforced by partial unique index).
export async function createActiveThresholds(input: CreateThresholdInput): Promise<ThresholdVersion> {
  return withTx(async (client) => {
    await client.query("UPDATE threshold_versions SET is_active = false WHERE is_active = true");
    const { rows } = await client.query<ThresholdRow>(
      `INSERT INTO threshold_versions
         (minimum_offers, winner_min_close_rate, winner_min_margin_pct,
          promising_min_interest_rate, weak_max_interest_rate, weak_max_sales,
          is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,true,$7)
       RETURNING *`,
      [
        input.minimumOffers,
        input.winnerMinCloseRate,
        input.winnerMinMarginPct,
        input.promisingMinInterestRate,
        input.weakMaxInterestRate,
        input.weakMaxSales,
        input.createdBy ?? "",
      ],
    );
    return mapRow(rows[0]);
  });
}
