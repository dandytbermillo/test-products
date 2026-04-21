"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { computeMetrics, errorsOf, validate, warningsOf } from "@/lib/calc";
import { downloadCsv, toCsv } from "@/lib/csv";
import { bannerCopy, computeExperimentTrust } from "@/lib/fairness";
import { type ProductRecord, type Thresholds, DEFAULT_THRESHOLDS } from "@/lib/types";

type SortKey = "productName" | "revenue" | "marginDollars" | "closeRate";
type LoadStatus = "loading" | "ready" | "error";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type AuthState = "loading" | "ready" | "redirecting" | "error";

const NUMERIC_FIELDS: ReadonlyArray<keyof ProductRecord> = [
  "offers", "interested", "quotes", "sales", "unitsSold", "price", "unitCost",
];

const DAILY_INPUT_FIELDS = new Set<keyof ProductRecord>([
  "offers", "interested", "quotes", "sales", "unitsSold",
]);

const LEGACY_PRODUCTS_KEY = "pea.products.v1";

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const money = (n: number) => n.toLocaleString(undefined, { style: "currency", currency: "USD" });
const confClass = (c: string) => `conf ${c.replace(/\s+/g, "-")}`;

// Where should a user go to fix this field? Daily-totals columns are worker
// territory; everything else is admin metadata.
function destinationFor(field: keyof ProductRecord): "Daily input" | "Experiments" {
  return DAILY_INPUT_FIELDS.has(field) ? "Daily input" : "Experiments";
}

// Legacy-notice guard. Only trigger when parsed localStorage is actually a
// non-empty array — presence of the key alone would misfire on "[]" which the
// old Analyzer persisted on every empty edit.
function hasLegacyProducts(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(LEGACY_PRODUCTS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

export default function AnalyzerPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [thresholds, setThresholds] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [salespersonFilter, setSalespersonFilter] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [confFilter, setConfFilter] = useState("");
  const [readyFilter, setReadyFilter] = useState("");
  const [advisoryFilter, setAdvisoryFilter] = useState<"" | "has" | "none">("");
  const [sortKey, setSortKey] = useState<SortKey>("productName");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [thresholdLoad, setThresholdLoad] = useState<LoadStatus>("loading");
  const [productsLoad, setProductsLoad] = useState<LoadStatus>("loading");
  const [showLegacyNotice, setShowLegacyNotice] = useState(false);

  // Auth bootstrap: admin-only page with role and mustChangePassword
  // branches matching /settings and /admin/users.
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
    setShowLegacyNotice(hasLegacyProducts());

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

    return () => {
      cancelled = true;
    };
  }, [authState]);

  const salespeople = useMemo(
    () => Array.from(new Set(products.map((p) => p.salesperson).filter(Boolean))).sort(),
    [products],
  );
  const segments = useMemo(
    () => Array.from(new Set(products.map((p) => p.customerSegment).filter(Boolean))).sort(),
    [products],
  );

  const withMetrics = useMemo(
    () => products.map((p) => ({ p, m: computeMetrics(p, thresholds), issues: validate(p) })),
    [products, thresholds],
  );

  const trust = useMemo(() => computeExperimentTrust(products), [products]);

  const rows = useMemo(() => {
    const filtered = withMetrics.filter(({ p, m, issues }) => {
      if (salespersonFilter && p.salesperson !== salespersonFilter) return false;
      if (segmentFilter && p.customerSegment !== segmentFilter) return false;
      if (classFilter && m.classification !== classFilter) return false;
      if (confFilter && m.confidence !== confFilter) return false;
      if (readyFilter && m.readiness !== readyFilter) return false;
      if (advisoryFilter) {
        const hasAdvisory = issues.some((i) => i.severity === "warn");
        if (advisoryFilter === "has" && !hasAdvisory) return false;
        if (advisoryFilter === "none" && hasAdvisory) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      const av = sortKey === "productName" ? a.p.productName : a.m[sortKey];
      const bv = sortKey === "productName" ? b.p.productName : b.m[sortKey];
      const cmp = typeof av === "number" && typeof bv === "number"
        ? av - bv
        : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return filtered;
  }, [withMetrics, salespersonFilter, segmentFilter, classFilter, confFilter, readyFilter, advisoryFilter, sortKey, sortDir]);

  const handleExport = () => {
    const csv = toCsv(rows.map((r) => r.p), thresholds, {
      fullProductCount: products.length,
      isFiltered: rows.length !== products.length,
    });
    downloadCsv(`product-experiments-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDir(key === "productName" ? "asc" : "desc");
    }
  };

  // Compute from the full, unfiltered list so filters can't hide issues from the summary.
  const allIssues = withMetrics.flatMap((r) =>
    r.issues.map((i) => ({
      severity: i.severity,
      productId: r.p.id,
      productName: r.p.productName || "(unnamed)",
      field: i.field,
      message: i.message,
    })),
  );
  const errors = allIssues.filter((i) => i.severity === "error");
  const warns = allIssues.filter((i) => i.severity === "warn");

  const fieldId = (productId: string, field: string) => `f-${productId}-${field}`;

  const clearRowFilters = () => {
    setSalespersonFilter("");
    setSegmentFilter("");
    setClassFilter("");
    setConfFilter("");
    setReadyFilter("");
    setAdvisoryFilter("");
  };

  // Read-only review surface: scroll + flash only. No focus call because cells
  // are no longer <input>s.
  const focusIssue = (productId: string, field: string) => {
    if (typeof document === "undefined") return;
    const id = fieldId(productId, field);
    const doFlash = () => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("flash");
      window.setTimeout(() => el.classList.remove("flash"), 1200);
    };
    if (document.getElementById(id)) {
      doFlash();
    } else {
      clearRowFilters();
      requestAnimationFrame(() => requestAnimationFrame(doFlash));
    }
  };

  if (authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (authState === "error") {
    return (
      <section className="card stack" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>Main analyzer</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the analyzer.</strong>{" "}
            {authError || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  return (
    <>
      <h1>Main analyzer</h1>

      <p className="correction-line">
        Daily totals on this page are rollup-derived and read-only. Edit experiment metadata on{" "}
        <Link href="/experiments">Open Experiments</Link> and daily counts on{" "}
        <Link href="/daily-input">Open Daily input</Link>.
      </p>

      {showLegacyNotice && (
        <div className="banner loading" role="status">
          <span>
            Legacy browser-local products from earlier versions are not shown here.
            Recreate them on Experiments if they still matter.
          </span>
        </div>
      )}

      <div className="toolbar">
        <select value={salespersonFilter} onChange={(e) => setSalespersonFilter(e.target.value)}>
          <option value="">All salespeople</option>
          {salespeople.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={segmentFilter} onChange={(e) => setSegmentFilter(e.target.value)}>
          <option value="">All segments</option>
          {segments.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option>Winner</option>
          <option>Promising</option>
          <option>Weak</option>
          <option>Inconclusive</option>
        </select>
        <select value={confFilter} onChange={(e) => setConfFilter(e.target.value)}>
          <option value="">All confidence</option>
          <option>High</option>
          <option>Low sample</option>
          <option>Data issues</option>
        </select>
        <select value={readyFilter} onChange={(e) => setReadyFilter(e.target.value)}>
          <option value="">All readiness</option>
          <option>Ready</option>
          <option>Needs evidence</option>
        </select>
        <select value={advisoryFilter} onChange={(e) => setAdvisoryFilter(e.target.value as "" | "has" | "none")}>
          <option value="">Any advisories</option>
          <option value="has">With advisories only</option>
          <option value="none">Without advisories</option>
        </select>
        <button onClick={handleExport}>Export CSV</button>
        <span style={{ marginLeft: "auto", color: "var(--muted)" }}>
          {rows.length} of {products.length} products
        </span>
      </div>

      {productsLoad === "loading" && (
        <div className="banner loading" role="status">
          <span>Loading experiment rollups…</span>
        </div>
      )}
      {productsLoad === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load experiment rollups from the server.</strong>{" "}
            Analyzer results below are not trustworthy until this is fixed.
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

      {errors.length > 0 && (
        <ul className="warn-list error">
          <li><strong>Errors ({errors.length})</strong> - fix on the surface below that owns the field. Click any error to jump to the row:</li>
          {errors.slice(0, 10).map((i, k) => (
            <li key={k}>
              <button
                type="button"
                className="issue-link"
                onClick={() => focusIssue(i.productId, i.field)}
              >
                {i.productName} - {i.message} · Fix on {destinationFor(i.field)}
              </button>
            </li>
          ))}
          {errors.length > 10 && <li>and {errors.length - 10} more</li>}
        </ul>
      )}
      {warns.length > 0 && (
        <ul className="warn-list">
          <li><strong>Advisories ({warns.length})</strong> - not errors, but reduce evidence strength. Click to jump:</li>
          {warns.slice(0, 10).map((i, k) => (
            <li key={k}>
              <button
                type="button"
                className="issue-link"
                onClick={() => focusIssue(i.productId, i.field)}
              >
                {i.productName} - {i.message} · Fix on {destinationFor(i.field)}
              </button>
            </li>
          ))}
          {warns.length > 10 && <li>and {warns.length - 10} more</li>}
        </ul>
      )}

      {trust.state === "Balance risk" && (
        <div className="banner warn" role="alert">
          <span>{bannerCopy(trust)}</span>
          <Link href="/dashboard">Open dashboard</Link>
        </div>
      )}

      <div className="table-wrap">
        <table className="analyzer">
          <colgroup>
            <col className="col-status" />
            <col className="col-name" />
            <col span={7} className="group-context" />
            <col span={7} className="group-input" />
            <col span={7} className="group-calc" />
          </colgroup>
          <thead>
            <tr className="group-row">
              <th></th>
              <th></th>
              <th colSpan={7} className="group-h group-context-h">Experiment context</th>
              <th colSpan={7} className="group-h group-input-h">Observed data</th>
              <th colSpan={7} className="group-h group-calc-h">Calculated</th>
            </tr>
            <tr>
              <th className="sticky-status">Status</th>
              <th className="sticky-name" onClick={() => toggleSort("productName")} style={{ cursor: "pointer" }}>Product</th>
              <th>SKU</th>
              <th>Category</th>
              <th>Salesperson</th>
              <th>Segment</th>
              <th>Channel</th>
              <th>Test start</th>
              <th>Test end</th>
              <th className="num">Offers</th>
              <th className="num">Interested</th>
              <th className="num">Quotes</th>
              <th className="num">Sales</th>
              <th className="num">Units</th>
              <th className="num">Price</th>
              <th className="num">Unit cost</th>
              <th className="num">Interest%</th>
              <th className="num" onClick={() => toggleSort("closeRate")} style={{ cursor: "pointer" }}>Close%</th>
              <th className="num" onClick={() => toggleSort("revenue")} style={{ cursor: "pointer" }}>Revenue</th>
              <th className="num" onClick={() => toggleSort("marginDollars")} style={{ cursor: "pointer" }}>Margin $</th>
              <th className="num">Margin%</th>
              <th>Confidence</th>
              <th>Ready</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, m, issues }) => {
              const errs = new Set(errorsOf(issues).map((i) => i.field));
              const warnFields = new Set(warningsOf(issues).map((i) => i.field));
              const tipFor = (f: keyof ProductRecord): string | undefined => {
                const msgs = issues.filter((i) => i.field === f).map((i) => i.message);
                return msgs.length ? msgs.join("\n") : undefined;
              };
              const statusTitle = [
                m.classificationReason,
                m.confidenceReason,
                m.readiness === "Ready" ? "Ready for evaluation" : `Needs evidence: ${m.readinessReasons.join("; ")}`,
              ].join("\n");
              // Read-only cell: wrap a span with the stable field id so
              // focusIssue can still scroll and flash it.
              const readonlyCell = (
                field: keyof ProductRecord,
                display: string,
                extraClass = "",
              ) => {
                const tone = errs.has(field) ? " invalid" : warnFields.has(field) ? " advisory" : "";
                return (
                  <td className={`${extraClass}${tone}`.trim()} title={tipFor(field)}>
                    <span id={fieldId(p.id, field)} className="cell-ro">{display}</span>
                  </td>
                );
              };
              return (
                <tr key={p.id}>
                  <td className="sticky-status" title={statusTitle}>
                    <span className={`badge ${m.classification}`}>{m.classification}</span>
                  </td>
                  <td className="sticky-name">
                    <span id={fieldId(p.id, "productName")} className="cell-ro strong">
                      {p.productName || "(unnamed)"}
                    </span>
                  </td>
                  {readonlyCell("sku", p.sku || "—")}
                  {readonlyCell("category", p.category || "—")}
                  {readonlyCell("salesperson", p.salesperson || "—")}
                  {readonlyCell("customerSegment", p.customerSegment || "—")}
                  {readonlyCell("channel", p.channel || "—")}
                  {readonlyCell("testPeriodStart", p.testPeriodStart || "—")}
                  {readonlyCell("testPeriodEnd", p.testPeriodEnd || "—")}
                  {NUMERIC_FIELDS.map((f) => {
                    const tone = errs.has(f) ? " invalid" : warnFields.has(f) ? " advisory" : "";
                    const raw = p[f] as number;
                    const display = f === "price" || f === "unitCost" ? money(raw) : raw.toString();
                    return (
                      <td key={f} className={`num${tone}`} title={tipFor(f)}>
                        <span id={fieldId(p.id, f)} className="cell-ro">{display}</span>
                      </td>
                    );
                  })}
                  <td className="num">{pct(m.interestRate)}</td>
                  <td className="num">{pct(m.closeRate)}</td>
                  <td className="num">{money(m.revenue)}</td>
                  <td className="num">{money(m.marginDollars)}</td>
                  <td className="num">{pct(m.marginPct)}</td>
                  <td title={m.confidenceReason}><span className={confClass(m.confidence)}>{m.confidence}</span></td>
                  <td title={m.readiness === "Ready" ? "Ready for evaluation" : m.readinessReasons.join("; ")}>
                    <span className={`ready ${m.readiness === "Ready" ? "ok" : "no"}`}>
                      {m.readiness === "Ready" ? "Ready" : "Needs evidence"}
                    </span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && productsLoad === "ready" && (
              <tr>
                <td colSpan={23} style={{ textAlign: "center", padding: 24, color: "var(--muted)" }}>
                  No rollup-backed experiments are ready for review yet. Create one on{" "}
                  <Link href="/experiments">Experiments</Link> and collect daily rows on{" "}
                  <Link href="/daily-input">Daily input</Link>. Legacy browser-local products from earlier
                  versions are not migrated; recreate them on Experiments as dailyRollup experiments.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <h2>Notes &amp; observed objections</h2>
      <div className="notes-grid">
        {rows.map(({ p }) => (
          <div key={p.id} className="note-card">
            <div className="note-head">
              <strong>{p.productName || "(unnamed)"}</strong>
              {p.salesperson && <span className="muted">{p.salesperson}</span>}
            </div>
            <div className="note-body">
              {p.notes ? p.notes : <span style={{ color: "var(--muted)" }}>No admin note recorded.</span>}
            </div>
          </div>
        ))}
        {rows.length === 0 && <div style={{ color: "var(--muted)" }}>No admin notes yet.</div>}
      </div>
    </>
  );
}
