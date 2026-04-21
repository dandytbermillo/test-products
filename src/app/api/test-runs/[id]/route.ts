import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import {
  deleteTestRun,
  getTestRun,
  updateTestRun,
} from "@/lib/db/test-runs";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);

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
  const row = await getTestRun(id);
  if (!row) {
    return NextResponse.json(
      { error: "test run not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(row, { headers: NO_STORE_HEADERS });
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
  const current = await getTestRun(id);
  if (!current) {
    return NextResponse.json(
      { error: "test run not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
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

  // testCode is immutable. Mirrors the Phase 1 rule on
  // /api/experiments/[id] PATCH.
  if ("testCode" in b) {
    return NextResponse.json(
      { error: "testCode cannot be changed" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  // Merge incoming patch onto current, then validate the merged result.
  const merged = {
    testName: typeof b.testName === "string" ? b.testName.trim() : current.testName,
    testPeriodStart:
      typeof b.testPeriodStart === "string" ? b.testPeriodStart : current.testPeriodStart,
    testPeriodEnd:
      typeof b.testPeriodEnd === "string" ? b.testPeriodEnd : current.testPeriodEnd,
  };

  const errors: string[] = [];
  if (!merged.testName) errors.push("testName is required");
  if (merged.testName.length > 120) errors.push("testName must be 120 characters or fewer");
  if (!isDateString(merged.testPeriodStart)) errors.push("testPeriodStart must be YYYY-MM-DD");
  if (!isDateString(merged.testPeriodEnd)) errors.push("testPeriodEnd must be YYYY-MM-DD");
  if (
    isDateString(merged.testPeriodStart) &&
    isDateString(merged.testPeriodEnd) &&
    merged.testPeriodEnd < merged.testPeriodStart
  ) {
    errors.push("testPeriodEnd cannot be before testPeriodStart");
  }

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const updated = await updateTestRun(id, {
    testName: merged.testName,
    testPeriodStart: merged.testPeriodStart,
    testPeriodEnd: merged.testPeriodEnd,
  });
  if (!updated) {
    return NextResponse.json(
      { error: "test run not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(updated, { headers: NO_STORE_HEADERS });
}

// DELETE is destructive: it cascades through product_experiments and
// daily_observations. Require a typed confirmation matching the target's
// exact test_code so a misclicked DELETE can't silently wipe a test
// run's history.
export async function DELETE(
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
  const current = await getTestRun(id);
  if (!current) {
    return NextResponse.json(
      { error: "test run not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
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
      { error: "body must be a JSON object (typed confirmation required)" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const b = body as Record<string, unknown>;
  const confirmTestCode = typeof b.confirmTestCode === "string" ? b.confirmTestCode : "";

  if (confirmTestCode !== current.testCode) {
    return NextResponse.json(
      {
        error: "confirmTestCode must exactly match the target test run's testCode",
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const removed = await deleteTestRun(id);
  if (!removed) {
    return NextResponse.json(
      { error: "test run not found" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
}
