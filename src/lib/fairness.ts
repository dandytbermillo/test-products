import type { ProductRecord } from "./types";

export type TrustDimension = "salesperson" | "customerSegment" | "channel";
export type ExperimentTrustState = "Balanced" | "Balance risk";

export interface SliceTotal {
  key: string;
  offers: number;
  share: number;
}

export interface ImbalanceTrigger {
  dimension: TrustDimension;
  leaderKey: string;
  leaderOffers: number;
  leaderShare: number;
}

export interface ExperimentTrustSummary {
  state: ExperimentTrustState;
  threshold: number;
  triggers: ImbalanceTrigger[];
  bySalesperson: SliceTotal[];
  bySegment: SliceTotal[];
  byChannel: SliceTotal[];
}

export const IMBALANCE_THRESHOLD = 0.6;

// Clamp to 0 so a negative-offer row (still editable, already flagged as a
// validation error elsewhere) can't corrupt shares or produce negative
// percentages in banners or export metadata.
const nonNegativeOffers = (p: ProductRecord): number => Math.max(0, p.offers);

export function sliceByOffers(products: ProductRecord[], field: TrustDimension): SliceTotal[] {
  const totals = new Map<string, number>();
  let grand = 0;
  for (const p of products) {
    const raw = (p[field] || "(unassigned)").trim() || "(unassigned)";
    const offers = nonNegativeOffers(p);
    totals.set(raw, (totals.get(raw) ?? 0) + offers);
    grand += offers;
  }
  return [...totals.entries()]
    .map(([key, offers]) => ({ key, offers, share: grand > 0 ? offers / grand : 0 }))
    .sort((a, b) => b.offers - a.offers);
}

export function computeExperimentTrust(
  products: ProductRecord[],
  threshold: number = IMBALANCE_THRESHOLD,
): ExperimentTrustSummary {
  const bySalesperson = sliceByOffers(products, "salesperson");
  const bySegment = sliceByOffers(products, "customerSegment");
  const byChannel = sliceByOffers(products, "channel");

  const dims: Array<[TrustDimension, SliceTotal[]]> = [
    ["salesperson", bySalesperson],
    ["customerSegment", bySegment],
    ["channel", byChannel],
  ];

  const triggers: ImbalanceTrigger[] = [];
  for (const [dim, slices] of dims) {
    if (slices.length <= 1) continue;
    const top = slices[0];
    if (top.offers === 0) continue;
    if (top.share >= threshold) {
      triggers.push({
        dimension: dim,
        leaderKey: top.key,
        leaderOffers: top.offers,
        leaderShare: top.share,
      });
    }
  }

  return {
    state: triggers.length > 0 ? "Balance risk" : "Balanced",
    threshold,
    triggers,
    bySalesperson,
    bySegment,
    byChannel,
  };
}

const DIMENSION_LABEL: Record<TrustDimension, string> = {
  salesperson: "salesperson",
  customerSegment: "segment",
  channel: "channel",
};

export function bannerCopy(summary: ExperimentTrustSummary): string {
  if (summary.state === "Balanced") return "";
  const triggers = summary.triggers;
  const fmtPct = (s: number) => `${(s * 100).toFixed(0)}%`;
  const part = (t: ImbalanceTrigger) =>
    `${fmtPct(t.leaderShare)} of offers came from ${t.leaderKey} (${DIMENSION_LABEL[t.dimension]})`;
  let lead: string;
  if (triggers.length === 1) lead = part(triggers[0]);
  else if (triggers.length === 2) lead = `${part(triggers[0])} and ${part(triggers[1])}`;
  else {
    const remaining = triggers.length - 2;
    lead = `${part(triggers[0])} and ${part(triggers[1])}, plus ${remaining} more imbalance${remaining === 1 ? "" : "s"}`;
  }
  return `Balance risk: ${lead}. Comparisons may reflect exposure imbalance more than product quality.`;
}
