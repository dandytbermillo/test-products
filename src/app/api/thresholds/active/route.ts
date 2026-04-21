import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { getActiveThresholds } from "@/lib/db/thresholds";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

// Threshold state changes whenever POST /api/thresholds writes a new active
// row. Any cached GET here would let one tab keep classifying with an old
// active row after another tab has replaced it — the exact staleness
// failure this endpoint is meant to prevent.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const active = await getActiveThresholds();
  if (!active) {
    return NextResponse.json(
      { error: "no active thresholds" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(active, {
    headers: NO_STORE_HEADERS,
  });
}
