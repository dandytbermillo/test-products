import type { ProductExperiment } from "./db/experiments";
import type { ExperimentRollup } from "./db/observations";
import type { ProductRecord } from "./types";

function emptyRollup(): ExperimentRollup {
  return {
    experimentId: "",
    offers: 0,
    interested: 0,
    quotes: 0,
    sales: 0,
    unitsSold: 0,
  };
}

export function toProductRecord(
  experiment: ProductExperiment,
  rollup: ExperimentRollup = emptyRollup(),
): ProductRecord {
  return {
    id: experiment.id,
    testName: experiment.testName,
    testCode: experiment.testCode,
    productName: experiment.productName,
    sku: experiment.sku,
    category: experiment.category,
    testPeriodStart: experiment.testPeriodStart,
    testPeriodEnd: experiment.testPeriodEnd,
    salesperson: experiment.salesperson,
    customerSegment: experiment.customerSegment,
    channel: experiment.channel,
    offers: rollup.offers,
    interested: rollup.interested,
    quotes: rollup.quotes,
    sales: rollup.sales,
    unitsSold: rollup.unitsSold,
    price: experiment.price,
    unitCost: experiment.unitCost,
    // Intentionally use adminNotes only. Daily worker notes are raw capture,
    // not the analyzer's summary-note field.
    notes: experiment.adminNotes,
    createdAt: experiment.createdAt,
    updatedAt: experiment.updatedAt,
  };
}

export function toProductRecords(
  experiments: ProductExperiment[],
  rollups: ExperimentRollup[],
): ProductRecord[] {
  const byExperiment = new Map(rollups.map((rollup) => [rollup.experimentId, rollup]));
  return experiments.map((experiment) => toProductRecord(experiment, byExperiment.get(experiment.id)));
}
