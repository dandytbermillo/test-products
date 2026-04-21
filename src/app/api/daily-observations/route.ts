import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-user";
import { listByDate, upsertObservation } from "@/lib/db/observations";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);
const isNonNegInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;

function validateObservationBody(b: Record<string, unknown>): { errors: string[] } {
  const errors: string[] = [];
  if (typeof b.experimentId !== "string" || !b.experimentId.trim()) errors.push("experimentId is required");
  if (!isDateString(b.observationDate)) errors.push("observationDate must be YYYY-MM-DD");
  if (!isNonNegInt(b.offers)) errors.push("offers must be a non-negative integer");
  if (!isNonNegInt(b.interested)) errors.push("interested must be a non-negative integer");
  if (!isNonNegInt(b.quotes)) errors.push("quotes must be a non-negative integer");
  if (!isNonNegInt(b.sales)) errors.push("sales must be a non-negative integer");
  if (!isNonNegInt(b.unitsSold)) errors.push("unitsSold must be a non-negative integer");

  if (isNonNegInt(b.offers) && isNonNegInt(b.interested) && b.interested > b.offers) {
    errors.push("interested cannot exceed offers");
  }
  if (isNonNegInt(b.offers) && isNonNegInt(b.quotes) && b.quotes > b.offers) {
    errors.push("quotes cannot exceed offers");
  }
  if (isNonNegInt(b.interested) && isNonNegInt(b.quotes) && b.quotes > b.interested) {
    errors.push("quotes cannot exceed interested");
  }
  if (isNonNegInt(b.offers) && isNonNegInt(b.sales) && b.sales > b.offers) {
    errors.push("sales cannot exceed offers");
  }
  if (isNonNegInt(b.interested) && isNonNegInt(b.sales) && b.sales > b.interested) {
    errors.push("sales cannot exceed interested");
  }
  if (isNonNegInt(b.quotes) && isNonNegInt(b.sales) && b.sales > b.quotes) {
    errors.push("sales cannot exceed quotes");
  }
  if (isNonNegInt(b.unitsSold) && isNonNegInt(b.sales) && b.unitsSold < b.sales) {
    errors.push("unitsSold must be at least sales");
  }
  return { errors };
}

export async function GET(req: Request) {
  let session;
  try {
    session = await requireUser();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  if (!isDateString(date)) {
    return NextResponse.json(
      { error: "date must be YYYY-MM-DD" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Compound filter: session user's own rows PLUS legacy NULL-user-id rows
  // whose normalized recorded_by matches the caller's display name. The
  // client no longer controls which rows it sees — any ?recordedBy=...
  // query param is ignored here.
  const rows = await listByDate(date, session.userId, session.displayName);
  return NextResponse.json(rows, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  let session;
  try {
    session = await requireUser();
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
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json(
      { error: "body must be a JSON object" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const b = body as Record<string, unknown>;
  const { errors } = validateObservationBody(b);
  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const row = await upsertObservation({
      experimentId: (b.experimentId as string).trim(),
      observationDate: b.observationDate as string,
      // Attribution is derived from the authenticated session. Any
      // recordedBy the client may have sent is ignored.
      recordedBy: session.displayName,
      recordedByUserId: session.userId,
      offers: b.offers as number,
      interested: b.interested as number,
      quotes: b.quotes as number,
      sales: b.sales as number,
      unitsSold: b.unitsSold as number,
      workerNotes: typeof b.workerNotes === "string" ? b.workerNotes : "",
    });
    return NextResponse.json(row, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "save failed";
    const status = message.includes("not found") ? 404 : 400;
    return NextResponse.json(
      { error: message },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
