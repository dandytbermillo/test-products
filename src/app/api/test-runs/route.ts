import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { createTestRun, listTestRuns } from "@/lib/db/test-runs";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);

export async function GET() {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const rows = await listTestRuns();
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

  // Admin types testName; testCode is server-generated and never read
  // from the client body. Any b.testCode is silently ignored.
  const testName = typeof b.testName === "string" ? b.testName.trim() : "";
  const testPeriodStart = b.testPeriodStart;
  const testPeriodEnd = b.testPeriodEnd;

  const errors: string[] = [];
  if (!testName) errors.push("testName is required");
  if (testName.length > 120) errors.push("testName must be 120 characters or fewer");
  if (!isDateString(testPeriodStart)) errors.push("testPeriodStart must be YYYY-MM-DD");
  if (!isDateString(testPeriodEnd)) errors.push("testPeriodEnd must be YYYY-MM-DD");
  if (
    isDateString(testPeriodStart) &&
    isDateString(testPeriodEnd) &&
    testPeriodEnd < testPeriodStart
  ) {
    errors.push("testPeriodEnd cannot be before testPeriodStart");
  }

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const created = await createTestRun({
    testName,
    testPeriodStart: testPeriodStart as string,
    testPeriodEnd: testPeriodEnd as string,
  });
  return NextResponse.json(created, {
    status: 201,
    headers: NO_STORE_HEADERS,
  });
}
