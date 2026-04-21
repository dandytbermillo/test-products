import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { createActiveThresholds } from "@/lib/db/thresholds";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const isNonNegInt = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= 0;

const isUnitRate = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;

export async function POST(req: Request) {
  let session;
  try {
    session = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid JSON body" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json(
      { error: "body must be a JSON object" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const b = body as Record<string, unknown>;

  // Per-field validation. Counts must be non-negative integers; rate fields
  // must be in [0, 1] (they are proportions, not percentages). Accepting
  // e.g. winnerMinCloseRate = 25 would silently corrupt every classification.
  const errors: string[] = [];
  if (!isNonNegInt(b.minimumOffers)) errors.push("minimumOffers must be a non-negative integer");
  if (!isNonNegInt(b.weakMaxSales)) errors.push("weakMaxSales must be a non-negative integer");
  if (!isUnitRate(b.winnerMinCloseRate)) errors.push("winnerMinCloseRate must be a number in [0, 1]");
  if (!isUnitRate(b.winnerMinMarginPct)) errors.push("winnerMinMarginPct must be a number in [0, 1]");
  if (!isUnitRate(b.promisingMinInterestRate)) errors.push("promisingMinInterestRate must be a number in [0, 1]");
  if (!isUnitRate(b.weakMaxInterestRate)) errors.push("weakMaxInterestRate must be a number in [0, 1]");

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // createdBy is derived from the authenticated admin's session — any
  // client-supplied value is ignored, parallel to how daily-observations
  // POST ignores client-supplied recordedBy.
  const created = await createActiveThresholds({
    minimumOffers: b.minimumOffers as number,
    weakMaxSales: b.weakMaxSales as number,
    winnerMinCloseRate: b.winnerMinCloseRate as number,
    winnerMinMarginPct: b.winnerMinMarginPct as number,
    promisingMinInterestRate: b.promisingMinInterestRate as number,
    weakMaxInterestRate: b.weakMaxInterestRate as number,
    createdBy: session.displayName,
  });

  return NextResponse.json(created, {
    status: 201,
    headers: NO_STORE_HEADERS,
  });
}
