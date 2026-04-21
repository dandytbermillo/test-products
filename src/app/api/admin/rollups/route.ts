import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { AuthError } from "@/lib/auth/require-user";
import { listActiveExperiments, listExperiments } from "@/lib/db/experiments";
import { getRollups } from "@/lib/db/observations";
import { toProductRecords } from "@/lib/rollups";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateString = (x: unknown): x is string => typeof x === "string" && DATE_RE.test(x);

export async function GET(req: Request) {
  try {
    await requireAdmin();
  } catch (err) {
    if (err instanceof AuthError) return err.response;
    throw err;
  }

  const { searchParams } = new URL(req.url);
  const activeOn = searchParams.get("activeOn");
  if (activeOn && !isDateString(activeOn)) {
    return NextResponse.json(
      { error: "activeOn must be YYYY-MM-DD" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const experiments = activeOn
    ? await listActiveExperiments(activeOn)
    : await listExperiments();

  // This route is for rollup-backed admin summaries. Manual-summary storage
  // has not landed yet, so exclude those rows instead of inventing totals.
  const rollupExperiments = experiments.filter((experiment) => experiment.inputMode === "dailyRollup");
  const rollups = rollupExperiments.length > 0
    ? await getRollups(rollupExperiments.map((experiment) => experiment.id))
    : [];

  return NextResponse.json(toProductRecords(rollupExperiments, rollups), {
    headers: NO_STORE_HEADERS,
  });
}
