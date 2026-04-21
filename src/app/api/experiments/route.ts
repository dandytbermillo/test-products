import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError, requireUser } from "@/lib/auth/require-user";
import {
  createExperiment,
  listActiveExperiments,
  listExperiments,
  type InputMode,
} from "@/lib/db/experiments";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);
const isNonNegNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const isInputMode = (x: unknown): x is InputMode => x === "manualSummary" || x === "dailyRollup";

// Step 6 decision 2: worker-safe only when activeOn is a non-empty
// trimmed string that looks like a date. `?activeOn=` and whitespace-
// only values collapse to "absent" and route to the admin-only branch.
// This removes parser-quirk ambiguity — the auth path never depends on
// how Next.js distinguishes null from "".
function isWorkerSafeActiveOn(raw: string | null): raw is string {
  if (raw === null) return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && DATE_RE.test(trimmed);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawActiveOn = searchParams.get("activeOn");

  if (isWorkerSafeActiveOn(rawActiveOn)) {
    // Worker-safe branch: any authenticated user can read the active
    // experiments list for a specific date. /daily-input depends on
    // this for its card list.
    try {
      await requireUser();
    } catch (err) {
      if (err instanceof AuthError) return err.response;
      throw err;
    }
    const rows = await listActiveExperiments(rawActiveOn.trim());
    return NextResponse.json(rows, { headers: NO_STORE_HEADERS });
  }

  // Admin-only branch: full experiment catalog, or a malformed /
  // missing activeOn value. In both cases the caller must be admin.
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  // If activeOn was present but invalid, surface the 400 only after
  // admin auth clears. Unauthenticated callers see 401 first (per
  // decision 10: auth before shape-revealing 400).
  if (rawActiveOn !== null && !isWorkerSafeActiveOn(rawActiveOn)) {
    return NextResponse.json(
      { error: "activeOn must be YYYY-MM-DD" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rows = await listExperiments();
  return NextResponse.json(rows, { headers: NO_STORE_HEADERS });
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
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
  const errors: string[] = [];

  // testName is admin-typed; testCode is server-generated and never
  // read from the client body. Any b.testCode is silently ignored.
  const testName = typeof b.testName === "string" ? b.testName.trim() : "";
  const productName = typeof b.productName === "string" ? b.productName.trim() : "";
  const sku = typeof b.sku === "string" ? b.sku.trim() : "";
  const category = typeof b.category === "string" ? b.category.trim() : "";
  const salesperson = typeof b.salesperson === "string" ? b.salesperson.trim() : "";
  const customerSegment = typeof b.customerSegment === "string" ? b.customerSegment.trim() : "";
  const channel = typeof b.channel === "string" ? b.channel.trim() : "";
  const adminNotes = typeof b.adminNotes === "string" ? b.adminNotes.trim() : "";
  const inputMode = b.inputMode === undefined ? "dailyRollup" : b.inputMode;
  const price = b.price ?? 0;
  const unitCost = b.unitCost ?? 0;
  const testPeriodStart = b.testPeriodStart;
  const testPeriodEnd = b.testPeriodEnd;

  if (!testName) errors.push("testName is required");
  if (testName.length > 120) errors.push("testName must be 120 characters or fewer");
  if (!productName) errors.push("productName is required");
  if (!sku) errors.push("sku is required");
  if (!isDateString(testPeriodStart)) errors.push("testPeriodStart must be YYYY-MM-DD");
  if (!isDateString(testPeriodEnd)) errors.push("testPeriodEnd must be YYYY-MM-DD");
  if (isDateString(testPeriodStart) && isDateString(testPeriodEnd) && testPeriodEnd < testPeriodStart) {
    errors.push("testPeriodEnd cannot be before testPeriodStart");
  }
  if (!isNonNegNumber(price)) errors.push("price must be a non-negative number");
  if (!isNonNegNumber(unitCost)) errors.push("unitCost must be a non-negative number");
  if (!isInputMode(inputMode)) errors.push("inputMode must be manualSummary or dailyRollup");

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const created = await createExperiment({
    testName,
    productName,
    sku,
    category,
    salesperson,
    customerSegment,
    channel,
    testPeriodStart: testPeriodStart as string,
    testPeriodEnd: testPeriodEnd as string,
    price: price as number,
    unitCost: unitCost as number,
    adminNotes,
    inputMode: inputMode as InputMode,
  });
  return NextResponse.json(created, {
    status: 201,
    headers: NO_STORE_HEADERS,
  });
}
