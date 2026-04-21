import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import {
  deleteExperiment,
  getExperiment,
  updateExperiment,
  type InputMode,
} from "@/lib/db/experiments";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);
const isNonNegNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const isInputMode = (x: unknown): x is InputMode => x === "manualSummary" || x === "dailyRollup";

function noStore(): HeadersInit {
  return { "Cache-Control": "no-store" };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  const row = await getExperiment(id);
  if (!row) {
    return NextResponse.json({ error: "experiment not found" }, { status: 404, headers: noStore() });
  }
  return NextResponse.json(row, { headers: noStore() });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  const current = await getExperiment(id);
  if (!current) {
    return NextResponse.json({ error: "experiment not found" }, { status: 404, headers: noStore() });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400, headers: noStore() });
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "body must be a JSON object" }, { status: 400, headers: noStore() });
  }
  const b = body as Record<string, unknown>;

  // Safety lock: inputMode cannot be changed via PATCH until the manualSummary
  // transition decision lands. Flipping dailyRollup <-> manualSummary while the
  // rollup endpoint excludes manualSummary rows and /daily-input does not filter
  // on inputMode would create a ghost state (visible to workers, invisible to
  // admin rollups, or vice versa). Wording locked between API and UI.
  if ("inputMode" in b) {
    return NextResponse.json(
      { error: "inputMode cannot be changed in this release" },
      { status: 400, headers: noStore() },
    );
  }

  // testCode is immutable in v1. Reject any attempt to change it with a
  // clear error — admins who want a new identifier must create a new
  // experiment. Mirrors the inputMode guard above.
  if ("testCode" in b) {
    return NextResponse.json(
      { error: "testCode cannot be changed" },
      { status: 400, headers: noStore() },
    );
  }

  // Merge incoming patch onto current row, then validate the merged result.
  // Same pattern as the daily-observations PATCH: partial updates must produce
  // a row that still satisfies every field-level and cross-field rule.
  const merged = {
    testName: typeof b.testName === "string" ? b.testName.trim() : current.testName,
    productName: typeof b.productName === "string" ? b.productName.trim() : current.productName,
    sku: typeof b.sku === "string" ? b.sku.trim() : current.sku,
    category: typeof b.category === "string" ? b.category.trim() : current.category,
    salesperson: typeof b.salesperson === "string" ? b.salesperson.trim() : current.salesperson,
    customerSegment: typeof b.customerSegment === "string" ? b.customerSegment.trim() : current.customerSegment,
    channel: typeof b.channel === "string" ? b.channel.trim() : current.channel,
    adminNotes: typeof b.adminNotes === "string" ? b.adminNotes.trim() : current.adminNotes,
    testPeriodStart: typeof b.testPeriodStart === "string" ? b.testPeriodStart : current.testPeriodStart,
    testPeriodEnd: typeof b.testPeriodEnd === "string" ? b.testPeriodEnd : current.testPeriodEnd,
    price: b.price === undefined ? current.price : b.price,
    unitCost: b.unitCost === undefined ? current.unitCost : b.unitCost,
    inputMode: current.inputMode,
  };

  const errors: string[] = [];
  if (!merged.testName) errors.push("testName is required");
  if (merged.testName.length > 120) errors.push("testName must be 120 characters or fewer");
  if (!merged.productName) errors.push("productName is required");
  if (!merged.sku) errors.push("sku is required");
  if (!isDateString(merged.testPeriodStart)) errors.push("testPeriodStart must be YYYY-MM-DD");
  if (!isDateString(merged.testPeriodEnd)) errors.push("testPeriodEnd must be YYYY-MM-DD");
  if (
    isDateString(merged.testPeriodStart) &&
    isDateString(merged.testPeriodEnd) &&
    merged.testPeriodEnd < merged.testPeriodStart
  ) {
    errors.push("testPeriodEnd cannot be before testPeriodStart");
  }
  if (!isNonNegNumber(merged.price)) errors.push("price must be a non-negative number");
  if (!isNonNegNumber(merged.unitCost)) errors.push("unitCost must be a non-negative number");
  // inputMode is kept from the current row and therefore already valid; no need
  // to re-check. Left unused helper available for future symmetry with POST.
  void isInputMode;

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: noStore() },
    );
  }

  try {
    const updated = await updateExperiment(id, {
      testName: merged.testName,
      productName: merged.productName,
      sku: merged.sku,
      category: merged.category,
      salesperson: merged.salesperson,
      customerSegment: merged.customerSegment,
      channel: merged.channel,
      adminNotes: merged.adminNotes,
      testPeriodStart: merged.testPeriodStart as string,
      testPeriodEnd: merged.testPeriodEnd as string,
      price: merged.price as number,
      unitCost: merged.unitCost as number,
      inputMode: merged.inputMode as InputMode,
    });
    if (!updated) {
      return NextResponse.json({ error: "experiment not found" }, { status: 404, headers: noStore() });
    }
    return NextResponse.json(updated, { headers: noStore() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "update failed";
    return NextResponse.json({ error: message }, { status: 400, headers: noStore() });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  const removed = await deleteExperiment(id);
  if (!removed) {
    return NextResponse.json({ error: "experiment not found" }, { status: 404, headers: noStore() });
  }
  // FK ON DELETE CASCADE already removes related daily_observations.
  return new NextResponse(null, { status: 204, headers: noStore() });
}
