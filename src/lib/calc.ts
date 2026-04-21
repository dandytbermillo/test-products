import type {
  Classification,
  Confidence,
  DerivedMetrics,
  ProductRecord,
  Readiness,
  Thresholds,
} from "./types";

const safeDiv = (n: number, d: number): number => (d > 0 ? n / d : 0);
const p0 = (n: number) => `${(n * 100).toFixed(0)}%`;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type Severity = "error" | "warn";

export interface RowValidation {
  field: keyof ProductRecord;
  message: string;
  severity: Severity;
}

export function validate(p: ProductRecord): RowValidation[] {
  const issues: RowValidation[] = [];
  const err = (field: keyof ProductRecord, message: string) =>
    issues.push({ field, message, severity: "error" });
  const warn = (field: keyof ProductRecord, message: string) =>
    issues.push({ field, message, severity: "warn" });

  // Hard integrity rules - each message includes the offending numbers and a fix direction.
  if (p.offers < 0) err("offers", `offers (${p.offers}) cannot be negative - set to 0 or higher`);
  if (p.interested < 0) err("interested", `interested (${p.interested}) cannot be negative - set to 0 or higher`);
  if (p.interested > p.offers) {
    err("interested", `interested (${p.interested}) cannot exceed offers (${p.offers}) - lower interested or raise offers`);
  }
  if (p.quotes > p.offers) {
    err("quotes", `quotes (${p.quotes}) cannot exceed offers (${p.offers}) - lower quotes or raise offers`);
  }
  if (p.quotes > p.interested) {
    err("quotes", `quotes (${p.quotes}) cannot exceed interested (${p.interested}) - lower quotes or raise interested`);
  }
  if (p.sales > p.offers) {
    err("sales", `sales (${p.sales}) cannot exceed offers (${p.offers}) - lower sales or raise offers`);
  }
  if (p.sales > p.interested) {
    err("sales", `sales (${p.sales}) cannot exceed interested (${p.interested}) - lower sales or raise interested`);
  }
  if (p.sales > p.quotes) {
    err("sales", `sales (${p.sales}) cannot exceed quotes (${p.quotes}) - lower sales or raise quotes`);
  }
  if (p.unitsSold < 0) err("unitsSold", `units sold (${p.unitsSold}) cannot be negative - set to 0 or higher`);
  if (p.unitsSold < p.sales) {
    err("unitsSold", `units sold (${p.unitsSold}) should be at least sales count (${p.sales}) - raise units sold to include multi-unit deals`);
  }
  if (p.price < 0) err("price", `price (${p.price}) cannot be negative - set to 0 or higher`);
  if (p.unitCost < 0) err("unitCost", `unit cost (${p.unitCost}) cannot be negative - set to 0 or higher`);
  if (p.testPeriodStart && p.testPeriodEnd && p.testPeriodEnd < p.testPeriodStart) {
    err("testPeriodEnd", `end date (${p.testPeriodEnd}) cannot be before start date (${p.testPeriodStart}) - adjust one of the dates`);
  }

  // Soft advisories - do not corrupt confidence, but lower readiness
  if (p.offers > 0) {
    if (!p.salesperson) warn("salesperson", "salesperson is blank - enter the rep running this experiment");
    if (!p.customerSegment) warn("customerSegment", "segment is blank - enter the customer segment tested");
    if (!p.channel) warn("channel", "channel is blank - enter where this was offered (store, phone, field, etc.)");
    if (!p.testPeriodStart) warn("testPeriodStart", "test period start is not set - add the start date");
    if (!p.testPeriodEnd) warn("testPeriodEnd", "test period end is not set - add the end date");
  }
  return issues;
}

export const errorsOf = (issues: RowValidation[]) => issues.filter((i) => i.severity === "error");
export const warningsOf = (issues: RowValidation[]) => issues.filter((i) => i.severity === "warn");

// ---------------------------------------------------------------------------
// Classification + reason
// ---------------------------------------------------------------------------

export function classifyWithReason(
  p: ProductRecord,
  m: Pick<DerivedMetrics, "closeRate" | "marginPct" | "interestRate">,
  t: Thresholds,
): { classification: Classification; reason: string } {
  if (p.offers < t.minimumOffers) {
    return {
      classification: "Inconclusive",
      reason: `Inconclusive because offers ${p.offers} < minimum ${t.minimumOffers}`,
    };
  }
  if (m.closeRate >= t.winnerMinCloseRate && m.marginPct >= t.winnerMinMarginPct) {
    return {
      classification: "Winner",
      reason: `Winner because Close% ${p0(m.closeRate)} >= ${p0(t.winnerMinCloseRate)} and Margin% ${p0(m.marginPct)} >= ${p0(t.winnerMinMarginPct)}`,
    };
  }
  if (m.interestRate <= t.weakMaxInterestRate && p.sales <= t.weakMaxSales) {
    return {
      classification: "Weak",
      reason: `Weak because Interest% ${p0(m.interestRate)} <= ${p0(t.weakMaxInterestRate)} and sales ${p.sales} <= ${t.weakMaxSales}`,
    };
  }
  if (m.interestRate >= t.promisingMinInterestRate) {
    return {
      classification: "Promising",
      reason: `Promising because Interest% ${p0(m.interestRate)} >= ${p0(t.promisingMinInterestRate)}`,
    };
  }
  return {
    classification: "Promising",
    reason: "Promising by default - did not meet Winner or Weak criteria",
  };
}

// ---------------------------------------------------------------------------
// Confidence (separate from classification)
// ---------------------------------------------------------------------------

export function confidenceWithReason(
  p: ProductRecord,
  issues: RowValidation[],
  t: Thresholds,
): { confidence: Confidence; reason: string } {
  if (errorsOf(issues).length > 0) {
    return { confidence: "Data issues", reason: "One or more validation errors - fix the red fields first." };
  }
  const comfortBar = t.minimumOffers * 2;
  if (p.offers < comfortBar) {
    return {
      confidence: "Low sample",
      reason: `Low sample because offers ${p.offers} < 2x minimum (${comfortBar}). Classification may shift with more data.`,
    };
  }
  return { confidence: "High", reason: `High because offers ${p.offers} >= 2x minimum (${comfortBar}) and no data issues.` };
}

// ---------------------------------------------------------------------------
// Readiness: stricter gate that rolls up validity + context completeness
// ---------------------------------------------------------------------------

export function readinessWithReasons(
  p: ProductRecord,
  issues: RowValidation[],
  classification: Classification,
  t: Thresholds,
): { readiness: Readiness; reasons: string[] } {
  const reasons: string[] = [];
  if (errorsOf(issues).length > 0) reasons.push("has validation errors");
  if (p.offers < t.minimumOffers) reasons.push(`offers ${p.offers} below minimum ${t.minimumOffers}`);
  if (!p.salesperson) reasons.push("salesperson missing");
  if (!p.customerSegment) reasons.push("segment missing");
  if (!p.channel) reasons.push("channel missing");
  if (!p.testPeriodStart || !p.testPeriodEnd) reasons.push("test period missing");
  if ((classification === "Weak" || classification === "Promising") && !p.notes.trim()) {
    reasons.push("notes empty on a non-winner - explain the observed pattern");
  }
  return { readiness: reasons.length === 0 ? "Ready" : "Needs evidence", reasons };
}

// ---------------------------------------------------------------------------
// Public: compute everything
// ---------------------------------------------------------------------------

export function computeMetrics(p: ProductRecord, t: Thresholds): DerivedMetrics {
  const revenue = p.unitsSold * p.price;
  const totalCost = p.unitsSold * p.unitCost;
  const marginDollars = revenue - totalCost;
  const base = {
    interestRate: safeDiv(p.interested, p.offers),
    quoteRate: safeDiv(p.quotes, p.offers),
    closeRate: safeDiv(p.sales, p.offers),
    closeFromInterest: safeDiv(p.sales, p.interested),
    revenue,
    totalCost,
    marginDollars,
    marginPct: safeDiv(marginDollars, revenue),
    marginPerOffer: safeDiv(marginDollars, p.offers),
  };
  const issues = validate(p);
  const { classification, reason: classificationReason } = classifyWithReason(p, base, t);
  const { confidence, reason: confidenceReason } = confidenceWithReason(p, issues, t);
  const { readiness, reasons: readinessReasons } = readinessWithReasons(p, issues, classification, t);
  return {
    ...base,
    classification,
    classificationReason,
    confidence,
    confidenceReason,
    readiness,
    readinessReasons,
  };
}
