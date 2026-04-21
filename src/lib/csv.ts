import { computeMetrics } from "./calc";
import { computeExperimentTrust } from "./fairness";
import type { ProductRecord, Thresholds } from "./types";

const HEADERS = [
  "productName", "testName", "testCode", "sku", "category", "salesperson", "customerSegment", "channel",
  "testPeriodStart", "testPeriodEnd",
  "offers", "interested", "quotes", "sales", "unitsSold", "price", "unitCost",
  "interestRate", "quoteRate", "closeRate", "closeFromInterest",
  "revenue", "totalCost", "marginDollars", "marginPct", "marginPerOffer",
  "classification", "classificationReason",
  "confidence", "confidenceReason",
  "readiness", "readinessReasons",
  "notes",
];

function esc(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export interface ExportContext {
  fullProductCount: number;
  isFiltered: boolean;
}

// Produce a CSV that embeds:
//   - the exact threshold set used to compute classification / confidence
//   - the export scope (fullDataset vs filteredSubset) so a downstream
//     reviewer can tell whether the file covers the whole experiment
//   - the experiment-trust signal describing the records in the file
// Metadata is emitted as `#`-prefixed comment lines at the top. Consumers
// that can't skip comments can strip the leading block.
export function toCsv(
  products: ProductRecord[],
  thresholds: Thresholds,
  ctx?: ExportContext,
): string {
  const now = new Date().toISOString();
  const fullProductCount = ctx?.fullProductCount ?? products.length;
  const isFiltered = ctx?.isFiltered ?? false;
  const trust = computeExperimentTrust(products);

  const meta: string[] = [
    `# Product Experiment Analyzer export`,
    `# exportedAt: ${now}`,
    `# exportScope: ${isFiltered ? "filteredSubset" : "fullDataset"}`,
    `# productCount: ${products.length}`,
    `# fullProductCount: ${fullProductCount}`,
    `# thresholds.minimumOffers: ${thresholds.minimumOffers}`,
    `# thresholds.winnerMinCloseRate: ${thresholds.winnerMinCloseRate}`,
    `# thresholds.winnerMinMarginPct: ${thresholds.winnerMinMarginPct}`,
    `# thresholds.promisingMinInterestRate: ${thresholds.promisingMinInterestRate}`,
    `# thresholds.weakMaxInterestRate: ${thresholds.weakMaxInterestRate}`,
    `# thresholds.weakMaxSales: ${thresholds.weakMaxSales}`,
    `# experimentTrustState: ${trust.state}`,
    `# experimentTrustThreshold: ${trust.threshold}`,
  ];
  for (const t of trust.triggers) {
    meta.push(
      `# experimentTrust.${t.dimension}: ${t.leaderKey} | ${(t.leaderShare * 100).toFixed(1)}% | ${t.leaderOffers} offers`,
    );
  }
  meta.push(``);

  const lines = [...meta, HEADERS.join(",")];
  for (const p of products) {
    const m = computeMetrics(p, thresholds);
    lines.push([
      p.productName, p.testName, p.testCode, p.sku, p.category, p.salesperson, p.customerSegment, p.channel,
      p.testPeriodStart, p.testPeriodEnd,
      p.offers, p.interested, p.quotes, p.sales, p.unitsSold, p.price, p.unitCost,
      m.interestRate.toFixed(4), m.quoteRate.toFixed(4), m.closeRate.toFixed(4), m.closeFromInterest.toFixed(4),
      m.revenue.toFixed(2), m.totalCost.toFixed(2), m.marginDollars.toFixed(2), m.marginPct.toFixed(4), m.marginPerOffer.toFixed(2),
      m.classification, m.classificationReason,
      m.confidence, m.confidenceReason,
      m.readiness, m.readinessReasons.join("; "),
      p.notes,
    ].map(esc).join(","));
  }
  return lines.join("\n");
}

export function downloadCsv(filename: string, csv: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
