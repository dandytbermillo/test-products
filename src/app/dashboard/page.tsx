"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { computeMetrics } from "@/lib/calc";
import {
  bannerCopy,
  computeExperimentTrust,
  IMBALANCE_THRESHOLD,
  type SliceTotal,
} from "@/lib/fairness";
import { DEFAULT_THRESHOLDS, type DerivedMetrics, type ProductRecord, type Thresholds } from "@/lib/types";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type AuthState = "loading" | "ready" | "redirecting" | "error";

const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD" });
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const confClass = (c: string) => `conf ${c.replace(/\s+/g, "-")}`;

type Row = { p: ProductRecord; m: DerivedMetrics };

function topByField<T extends number>(rows: Row[], slice: keyof ProductRecord, metric: (r: Row) => T): { slice: string; row: Row }[] {
  const grouped = new Map<string, Row>();
  for (const r of rows) {
    const k = ((r.p[slice] as string) || "(unassigned)").trim() || "(unassigned)";
    const current = grouped.get(k);
    if (!current || metric(r) > metric(current)) grouped.set(k, r);
  }
  return [...grouped.entries()]
    .map(([slice, row]) => ({ slice, row }))
    .sort((a, b) => metric(b.row) - metric(a.row));
}

function weakestByField(rows: Row[], slice: keyof ProductRecord, minOffers: number): { slice: string; row: Row }[] {
  const eligible = rows.filter((r) => r.p.offers >= minOffers);
  const grouped = new Map<string, Row>();
  for (const r of eligible) {
    const k = ((r.p[slice] as string) || "(unassigned)").trim() || "(unassigned)";
    const current = grouped.get(k);
    if (!current || r.m.closeRate < current.m.closeRate) grouped.set(k, r);
  }
  return [...grouped.entries()]
    .map(([slice, row]) => ({ slice, row }))
    .sort((a, b) => a.row.m.closeRate - b.row.m.closeRate);
}

export default function DashboardPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [thresholds, setThresholds] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [thresholdLoad, setThresholdLoad] = useState<"loading" | "ready" | "error">("loading");
  const [productsLoad, setProductsLoad] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          setAuthState("redirecting");
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          setAuthError(`failed to check session (${res.status})`);
          setAuthState("error");
          return;
        }
        const body = (await res.json()) as { user: AuthUser };
        if (cancelled) return;
        if (body.user.role !== "admin") {
          setAuthState("redirecting");
          router.replace("/daily-input");
          return;
        }
        if (body.user.mustChangePassword) {
          setAuthState("redirecting");
          router.replace("/change-password");
          return;
        }
        setAuthState("ready");
      } catch (error) {
        if (cancelled) return;
        setAuthError(error instanceof Error ? error.message : "bootstrap failed");
        setAuthState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (authState !== "ready") return;
    let cancelled = false;
    fetch("/api/admin/rollups", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        return res.json();
      })
      .then((rows: ProductRecord[]) => {
        if (cancelled) return;
        setProducts(rows);
        setProductsLoad("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("failed to load rollup-backed products", err);
        setProductsLoad("error");
      });
    fetch("/api/thresholds/active", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        return res.json();
      })
      .then((row) => {
        if (cancelled) return;
        setThresholds({
          minimumOffers: row.minimumOffers,
          winnerMinCloseRate: row.winnerMinCloseRate,
          winnerMinMarginPct: row.winnerMinMarginPct,
          promisingMinInterestRate: row.promisingMinInterestRate,
          weakMaxInterestRate: row.weakMaxInterestRate,
          weakMaxSales: row.weakMaxSales,
        });
        setThresholdLoad("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("failed to load active thresholds", err);
        setThresholdLoad("error");
      });
    return () => {
      cancelled = true;
    };
  }, [authState]);

  // Trust is a dataset-level signal; it depends only on raw product fields
  // (offers, salesperson, customerSegment, channel), never on classification
  // thresholds or derived metrics.
  const trust = useMemo(() => computeExperimentTrust(products), [products]);

  const stats = useMemo(() => {
    const enriched: Row[] = products.map((p) => ({ p, m: computeMetrics(p, thresholds) }));
    const totals = enriched.reduce(
      (acc, { p, m }) => {
        acc.offers += p.offers;
        acc.sales += p.sales;
        acc.revenue += m.revenue;
        acc.margin += m.marginDollars;
        acc.classes[m.classification]++;
        acc.confidence[m.confidence]++;
        acc.readiness[m.readiness]++;
        return acc;
      },
      {
        offers: 0, sales: 0, revenue: 0, margin: 0,
        classes: { Winner: 0, Promising: 0, Weak: 0, Inconclusive: 0 } as Record<string, number>,
        confidence: { "High": 0, "Low sample": 0, "Data issues": 0 } as Record<string, number>,
        readiness: { "Ready": 0, "Needs evidence": 0 } as Record<string, number>,
      },
    );
    const topRevenue = [...enriched].sort((a, b) => b.m.revenue - a.m.revenue).slice(0, 5);
    const topMargin = [...enriched].sort((a, b) => b.m.marginDollars - a.m.marginDollars).slice(0, 5);
    const weakest = [...enriched]
      .filter(({ p }) => p.offers >= thresholds.minimumOffers)
      .sort((a, b) => a.m.closeRate - b.m.closeRate)
      .slice(0, 5);

    const topRevBySegment = topByField(enriched, "customerSegment", (r) => r.m.revenue);
    const topMargBySalesperson = topByField(enriched, "salesperson", (r) => r.m.marginDollars);
    const weakestByChannel = weakestByField(enriched, "channel", thresholds.minimumOffers);

    return {
      totals, topRevenue, topMargin, weakest,
      topRevBySegment, topMargBySalesperson, weakestByChannel,
    };
  }, [products, thresholds]);

  const localImbalance = (slice: SliceTotal[], label: string) => {
    if (slice.length <= 1 || slice[0].offers === 0) return null;
    if (slice[0].share >= IMBALANCE_THRESHOLD) {
      return (
        <div className="imbalance-warn">
          Heads up: {pct(slice[0].share)} of offers came from <strong>{slice[0].key}</strong>.
          Scores may reflect {label} effects more than product quality.
        </div>
      );
    }
    return null;
  };

  const renderSlice = (slice: SliceTotal[]) => (
    <ul className="top-list">
      {slice.map((s) => (
        <li key={s.key}>
          <span>{s.key}</span>
          <span className="slice-bar-wrap">
            <span className="slice-bar" style={{ width: `${Math.max(4, s.share * 100)}%` }} />
            <span className="slice-num">{s.offers} ({pct(s.share)})</span>
          </span>
        </li>
      ))}
      {slice.length === 0 && <li style={{ color: "var(--muted)" }}>No data</li>}
    </ul>
  );

  const dataIssuesCount = stats.totals.confidence["Data issues"];

  if (authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (authState === "error") {
    return (
      <section className="card stack" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>Summary dashboard</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the dashboard.</strong>{" "}
            {authError || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  return (
    <>
      <h1>Summary dashboard</h1>

      <p className="correction-line">
        All figures on this page are rollup-derived and read-only. Edit experiment metadata on{" "}
        <Link href="/experiments">Open Experiments</Link>; fix daily counts on{" "}
        <Link href="/daily-input">Open Daily input</Link>.
      </p>

      {productsLoad === "loading" && (
        <div className="banner loading" role="status">
          <span>Loading experiment rollups…</span>
        </div>
      )}
      {productsLoad === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load experiment rollups from the server.</strong>{" "}
            Dashboard figures below are not trustworthy until this is fixed.
          </span>
        </div>
      )}

      {thresholdLoad === "loading" && (
        <div className="banner loading" role="status">
          <span>Loading active thresholds…</span>
        </div>
      )}
      {thresholdLoad === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load active thresholds from the server.</strong>{" "}
            Classifications below are not trustworthy until this is fixed.
          </span>
        </div>
      )}

      {dataIssuesCount > 0 && (
        <div className="banner error" role="alert">
          <span>
            <strong>{dataIssuesCount}</strong> {dataIssuesCount === 1 ? "product has" : "products have"} data issues.
            Totals and classifications below may be distorted until these are fixed.
          </span>
          <Link href="/">Open analyzer to fix</Link>
        </div>
      )}

      {trust.state === "Balance risk" && (
        <div className="banner warn" role="alert">
          <span>{bannerCopy(trust)}</span>
          <a href="#exposure-balance">See balance sections</a>
        </div>
      )}

      <div className="cards">
        <div className="card"><div className="label">Products tested</div><div className="value">{products.length}</div></div>
        <div className="card"><div className="label">Total offers</div><div className="value">{stats.totals.offers}</div></div>
        <div className="card"><div className="label">Total sales</div><div className="value">{stats.totals.sales}</div></div>
        <div className="card"><div className="label">Total revenue</div><div className="value">{money(stats.totals.revenue)}</div></div>
        <div className="card"><div className="label">Total margin</div><div className="value">{money(stats.totals.margin)}</div></div>
        <div className="card">
          <div className="label">Experiment trust</div>
          <div className="value" style={{ color: trust.state === "Balanced" ? "var(--winner)" : "var(--warn)" }}>
            {trust.state}
          </div>
          <div style={{ color: "var(--muted)", marginTop: 4, fontSize: 12 }}>
            {trust.state === "Balanced"
              ? "No exposure dimension exceeds the 60% concentration threshold."
              : "At least one exposure dimension is concentrated enough to weaken comparisons."}
          </div>
        </div>
      </div>

      <h2>Classification breakdown</h2>
      <div className="cards">
        {(["Winner", "Promising", "Weak", "Inconclusive"] as const).map((cls) => {
          const count = stats.totals.classes[cls];
          const share = products.length > 0 ? count / products.length : 0;
          return (
            <div key={cls} className="card">
              <div className="label"><span className={`badge ${cls}`}>{cls}</span></div>
              <div className="value">{count}</div>
              <div style={{ color: "var(--muted)", marginTop: 4 }}>{pct(share)} of products</div>
            </div>
          );
        })}
      </div>

      <h2>Confidence breakdown</h2>
      <div className="cards">
        {(["High", "Low sample", "Data issues"] as const).map((c) => {
          const count = stats.totals.confidence[c];
          const share = products.length > 0 ? count / products.length : 0;
          return (
            <div key={c} className="card">
              <div className="label"><span className={confClass(c)}>{c}</span></div>
              <div className="value">{count}</div>
              <div style={{ color: "var(--muted)", marginTop: 4 }}>{pct(share)} of products</div>
            </div>
          );
        })}
      </div>

      <h2>Evidence readiness</h2>
      <div className="cards">
        {(["Ready", "Needs evidence"] as const).map((r) => {
          const count = stats.totals.readiness[r];
          const share = products.length > 0 ? count / products.length : 0;
          return (
            <div key={r} className="card">
              <div className="label"><span className={`ready ${r === "Ready" ? "ok" : "no"}`}>{r}</span></div>
              <div className="value">{count}</div>
              <div style={{ color: "var(--muted)", marginTop: 4 }}>{pct(share)} of products</div>
            </div>
          );
        })}
      </div>

      <h2 id="exposure-balance">Exposure balance</h2>
      <p style={{ color: "var(--muted)" }}>
        How offers are distributed across the test dimensions. A heavy tilt means results may be driven by who/where/which segment, not the product.
      </p>
      <div className="slice-cards">
        <div className="card">
          <div className="label">Offers by salesperson</div>
          {localImbalance(trust.bySalesperson, "salesperson")}
          {renderSlice(trust.bySalesperson)}
        </div>
        <div className="card">
          <div className="label">Offers by segment</div>
          {localImbalance(trust.bySegment, "segment")}
          {renderSlice(trust.bySegment)}
        </div>
        <div className="card">
          <div className="label">Offers by channel</div>
          {localImbalance(trust.byChannel, "channel")}
          {renderSlice(trust.byChannel)}
        </div>
      </div>

      <h2>Top revenue</h2>
      <div className="card">
        <ul className="top-list">
          {stats.topRevenue.map(({ p, m }, i) => (
            <li key={p.id}>
              <span><strong>{i + 1}.</strong> {p.productName || "(unnamed)"} <span className={`badge ${m.classification}`}>{m.classification}</span> <span className={confClass(m.confidence)}>{m.confidence}</span></span>
              <span>{money(m.revenue)}</span>
            </li>
          ))}
          {stats.topRevenue.length === 0 && <li style={{ color: "var(--muted)" }}>No data</li>}
        </ul>
      </div>

      <h2>Top margin</h2>
      <div className="card">
        <ul className="top-list">
          {stats.topMargin.map(({ p, m }, i) => (
            <li key={p.id}>
              <span><strong>{i + 1}.</strong> {p.productName || "(unnamed)"} <span className={`badge ${m.classification}`}>{m.classification}</span> <span className={confClass(m.confidence)}>{m.confidence}</span></span>
              <span>{money(m.marginDollars)}</span>
            </li>
          ))}
          {stats.topMargin.length === 0 && <li style={{ color: "var(--muted)" }}>No data</li>}
        </ul>
      </div>

      <h2>Weakest close rate (past minimum offers)</h2>
      <div className="card">
        <ul className="top-list">
          {stats.weakest.map(({ p, m }, i) => (
            <li key={p.id}>
              <span><strong>{i + 1}.</strong> {p.productName || "(unnamed)"} <span className={`badge ${m.classification}`}>{m.classification}</span> <span className={confClass(m.confidence)}>{m.confidence}</span></span>
              <span>{pct(m.closeRate)}</span>
            </li>
          ))}
          {stats.weakest.length === 0 && <li style={{ color: "var(--muted)" }}>No qualifying products yet</li>}
        </ul>
      </div>

      <h2>Slice-aware rankings</h2>
      <div className="slice-cards">
        <div className="card">
          <div className="label">Top revenue product per segment</div>
          <ul className="top-list">
            {stats.topRevBySegment.map(({ slice, row }) => (
              <li key={slice}>
                <span><strong>{slice}</strong> - {row.p.productName || "(unnamed)"}</span>
                <span>{money(row.m.revenue)}</span>
              </li>
            ))}
            {stats.topRevBySegment.length === 0 && <li style={{ color: "var(--muted)" }}>No data</li>}
          </ul>
        </div>
        <div className="card">
          <div className="label">Top margin product per salesperson</div>
          <ul className="top-list">
            {stats.topMargBySalesperson.map(({ slice, row }) => (
              <li key={slice}>
                <span><strong>{slice}</strong> - {row.p.productName || "(unnamed)"}</span>
                <span>{money(row.m.marginDollars)}</span>
              </li>
            ))}
            {stats.topMargBySalesperson.length === 0 && <li style={{ color: "var(--muted)" }}>No data</li>}
          </ul>
        </div>
        <div className="card">
          <div className="label">Weakest close rate per channel</div>
          <ul className="top-list">
            {stats.weakestByChannel.map(({ slice, row }) => (
              <li key={slice}>
                <span><strong>{slice}</strong> - {row.p.productName || "(unnamed)"}</span>
                <span>{pct(row.m.closeRate)}</span>
              </li>
            ))}
            {stats.weakestByChannel.length === 0 && <li style={{ color: "var(--muted)" }}>No qualifying products yet</li>}
          </ul>
        </div>
      </div>
    </>
  );
}
