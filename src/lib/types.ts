export type Classification = "Winner" | "Promising" | "Weak" | "Inconclusive";
export type Confidence = "High" | "Low sample" | "Data issues";
export type Readiness = "Ready" | "Needs evidence";

export interface ProductRecord {
  id: string;
  testName: string;
  testCode: string;
  productName: string;
  sku: string;
  category: string;
  testPeriodStart: string;
  testPeriodEnd: string;
  salesperson: string;
  customerSegment: string;
  channel: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
  price: number;
  unitCost: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Thresholds {
  minimumOffers: number;
  winnerMinCloseRate: number;
  winnerMinMarginPct: number;
  promisingMinInterestRate: number;
  weakMaxInterestRate: number;
  weakMaxSales: number;
}

export interface DerivedMetrics {
  interestRate: number;
  quoteRate: number;
  closeRate: number;
  closeFromInterest: number;
  revenue: number;
  totalCost: number;
  marginDollars: number;
  marginPct: number;
  marginPerOffer: number;
  classification: Classification;
  classificationReason: string;
  confidence: Confidence;
  confidenceReason: string;
  readiness: Readiness;
  readinessReasons: string[];
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  minimumOffers: 20,
  winnerMinCloseRate: 0.2,
  winnerMinMarginPct: 0.3,
  promisingMinInterestRate: 0.3,
  weakMaxInterestRate: 0.1,
  weakMaxSales: 1,
};

export function emptyProduct(): ProductRecord {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    testName: "",
    testCode: "",
    productName: "",
    sku: "",
    category: "",
    testPeriodStart: "",
    testPeriodEnd: "",
    salesperson: "",
    customerSegment: "",
    channel: "",
    offers: 0,
    interested: 0,
    quotes: 0,
    sales: 0,
    unitsSold: 0,
    price: 0,
    unitCost: 0,
    notes: "",
    createdAt: now,
    updatedAt: now,
  };
}
