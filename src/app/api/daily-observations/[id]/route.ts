import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-user";
import {
  deleteObservation,
  getObservation,
  updateObservation,
  type UpdateObservationInput,
} from "@/lib/db/observations";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);
const isNonNegInt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;

function forbid(): Response {
  return NextResponse.json(
    { error: "forbidden" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let session;
  try {
    session = await requireUser();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  const current = await getObservation(id);
  if (!current) {
    return NextResponse.json(
      { error: "observation not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Worker-only ownership: a worker can only edit rows whose
  // recorded_by_user_id matches their own. Admins are not bound by this
  // (cross-worker correction by admins is a later enhancement). Legacy
  // rows with NULL recorded_by_user_id are also not editable by workers
  // via this route — they need to be adopted via a POST on the same slot
  // first.
  if (session.role === "worker" && current.recordedByUserId !== session.userId) {
    return forbid();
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

  // Build the merged input. Attribution fields (recordedBy,
  // recordedByUserId) are intentionally absent from UpdateObservationInput
  // so they cannot be rewritten on PATCH. Any client-provided values are
  // silently ignored.
  const merged = {
    experimentId: typeof b.experimentId === "string" ? b.experimentId : current.experimentId,
    observationDate: typeof b.observationDate === "string" ? b.observationDate : current.observationDate,
    offers: b.offers ?? current.offers,
    interested: b.interested ?? current.interested,
    quotes: b.quotes ?? current.quotes,
    sales: b.sales ?? current.sales,
    unitsSold: b.unitsSold ?? current.unitsSold,
    workerNotes: typeof b.workerNotes === "string" ? b.workerNotes : current.workerNotes,
  };

  const errors: string[] = [];
  if (!merged.experimentId.trim()) errors.push("experimentId is required");
  if (!isDateString(merged.observationDate)) errors.push("observationDate must be YYYY-MM-DD");
  if (!isNonNegInt(merged.offers)) errors.push("offers must be a non-negative integer");
  if (!isNonNegInt(merged.interested)) errors.push("interested must be a non-negative integer");
  if (!isNonNegInt(merged.quotes)) errors.push("quotes must be a non-negative integer");
  if (!isNonNegInt(merged.sales)) errors.push("sales must be a non-negative integer");
  if (!isNonNegInt(merged.unitsSold)) errors.push("unitsSold must be a non-negative integer");
  if (isNonNegInt(merged.interested) && isNonNegInt(merged.offers) && merged.interested > merged.offers) {
    errors.push("interested cannot exceed offers");
  }
  if (isNonNegInt(merged.quotes) && isNonNegInt(merged.offers) && merged.quotes > merged.offers) {
    errors.push("quotes cannot exceed offers");
  }
  if (isNonNegInt(merged.quotes) && isNonNegInt(merged.interested) && merged.quotes > merged.interested) {
    errors.push("quotes cannot exceed interested");
  }
  if (isNonNegInt(merged.sales) && isNonNegInt(merged.offers) && merged.sales > merged.offers) {
    errors.push("sales cannot exceed offers");
  }
  if (isNonNegInt(merged.sales) && isNonNegInt(merged.interested) && merged.sales > merged.interested) {
    errors.push("sales cannot exceed interested");
  }
  if (isNonNegInt(merged.sales) && isNonNegInt(merged.quotes) && merged.sales > merged.quotes) {
    errors.push("sales cannot exceed quotes");
  }
  if (isNonNegInt(merged.unitsSold) && isNonNegInt(merged.sales) && merged.unitsSold < merged.sales) {
    errors.push("unitsSold must be at least sales");
  }
  if (errors.length > 0) {
    return NextResponse.json(
      { error: "validation failed", details: errors },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const nextInput: UpdateObservationInput = {
    experimentId: merged.experimentId,
    observationDate: merged.observationDate,
    offers: merged.offers as number,
    interested: merged.interested as number,
    quotes: merged.quotes as number,
    sales: merged.sales as number,
    unitsSold: merged.unitsSold as number,
    workerNotes: merged.workerNotes,
  };

  try {
    const updated = await updateObservation(id, nextInput);
    if (!updated) {
      return NextResponse.json(
        { error: "observation not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(updated, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const err = error as { code?: string; message?: string };
    const status = err.code === "23505" ? 409 : err.message?.includes("not found") ? 404 : 400;
    return NextResponse.json(
      { error: err.message ?? "update failed" },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let session;
  try {
    session = await requireUser();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { id } = await params;
  const current = await getObservation(id);
  if (!current) {
    return NextResponse.json(
      { error: "observation not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (session.role === "worker" && current.recordedByUserId !== session.userId) {
    return forbid();
  }

  const removed = await deleteObservation(id);
  if (!removed) {
    return NextResponse.json(
      { error: "observation not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
