"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { UserToolbar } from "@/components/UserToolbar";
import { computeMetrics } from "@/lib/calc";
import { DEFAULT_THRESHOLDS, emptyProduct, type Thresholds } from "@/lib/types";

type Field = {
  key: keyof Thresholds;
  label: string;
  help: string;
  step: string;
  format: "int" | "pct";
};

const FIELDS: Field[] = [
  { key: "minimumOffers", label: "Minimum offers required", help: "Below this, products are marked Inconclusive.", step: "1", format: "int" },
  { key: "winnerMinCloseRate", label: "Winner: minimum close rate", help: "Sales divided by offers. 0.20 = 20%.", step: "0.01", format: "pct" },
  { key: "winnerMinMarginPct", label: "Winner: minimum margin %", help: "Margin dollars divided by revenue. 0.30 = 30%.", step: "0.01", format: "pct" },
  { key: "promisingMinInterestRate", label: "Promising: minimum interest rate", help: "Interested divided by offers. 0.30 = 30%.", step: "0.01", format: "pct" },
  { key: "weakMaxInterestRate", label: "Weak: maximum interest rate", help: "At or below this interest rate, with low sales, flags Weak.", step: "0.01", format: "pct" },
  { key: "weakMaxSales", label: "Weak: maximum sales count", help: "At or below this sales count, with low interest, flags Weak.", step: "1", format: "int" },
];

type Sample = { label: string; offers: number; interested: number; sales: number; unitsSold: number; price: number; unitCost: number };
const SAMPLES: Sample[] = [
  { label: "Strong performer",         offers: 80, interested: 45, sales: 20, unitsSold: 20, price: 100, unitCost: 50 },
  { label: "High interest, low close", offers: 80, interested: 35, sales: 4,  unitsSold: 4,  price: 100, unitCost: 60 },
  { label: "No traction",              offers: 80, interested: 4,  sales: 0,  unitsSold: 0,  price: 100, unitCost: 60 },
  { label: "Barely past minimum",      offers: 22, interested: 9,  sales: 4,  unitsSold: 4,  price: 100, unitCost: 50 },
  { label: "Too early to tell",        offers: 5,  interested: 2,  sales: 1,  unitsSold: 1,  price: 100, unitCost: 60 },
  { label: "Inconsistent data",        offers: 50, interested: 10, sales: 15, unitsSold: 15, price: 100, unitCost: 60 },
];

const confClass = (c: string) => `conf ${c.replace(/\s+/g, "-")}`;

type LoadStatus = "loading" | "ready" | "error";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type AuthState = "loading" | "ready" | "redirecting" | "error";

export default function SettingsPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const [t, setT] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [thresholdLoad, setThresholdLoad] = useState<LoadStatus>("loading");
  const [savedAt, setSavedAt] = useState<string | null>(null);

  // Auth bootstrap: admin-only page with mustChangePassword redirect,
  // matching /admin/users. Uses cache: 'no-store' so logouts / admin
  // deactivation / password-change in another tab don't leave this tab
  // rendering against a stale session.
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

  const loadActive = useCallback(async () => {
    setThresholdLoad("loading");
    try {
      const res = await fetch("/api/thresholds/active", { cache: "no-store" });
      if (!res.ok) throw new Error(`${res.status}`);
      const row = await res.json();
      setT({
        minimumOffers: row.minimumOffers,
        winnerMinCloseRate: row.winnerMinCloseRate,
        winnerMinMarginPct: row.winnerMinMarginPct,
        promisingMinInterestRate: row.promisingMinInterestRate,
        weakMaxInterestRate: row.weakMaxInterestRate,
        weakMaxSales: row.weakMaxSales,
      });
      setThresholdLoad("ready");
    } catch (err) {
      console.error("failed to load active thresholds", err);
      setThresholdLoad("error");
    }
  }, []);

  // Only fetch thresholds after the auth gate is cleared. Firing the
  // load unconditionally on mount would waste a request on anonymous /
  // worker callers who are about to be redirected.
  useEffect(() => {
    if (authState !== "ready") return;
    void loadActive();
  }, [authState, loadActive]);

  const update = (key: keyof Thresholds, value: number) =>
    setT((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    const res = await fetch("/api/thresholds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(t),
    });
    if (res.status === 401) {
      router.replace("/login");
      return;
    }
    if (res.status === 428) {
      router.replace("/change-password");
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "unknown error" }));
      alert(`Save failed: ${err.error ?? res.status}`);
      return;
    }
    const row = await res.json();
    setT({
      minimumOffers: row.minimumOffers,
      winnerMinCloseRate: row.winnerMinCloseRate,
      winnerMinMarginPct: row.winnerMinMarginPct,
      promisingMinInterestRate: row.promisingMinInterestRate,
      weakMaxInterestRate: row.weakMaxInterestRate,
      weakMaxSales: row.weakMaxSales,
    });
    setSavedAt(new Date().toLocaleTimeString());
  };

  const reset = () => {
    setT(DEFAULT_THRESHOLDS);
  };

  const previews = useMemo(() => {
    return SAMPLES.map((s) => {
      const p = { ...emptyProduct(), ...s, quotes: s.interested };
      return { label: s.label, metrics: computeMetrics(p, t) };
    });
  }, [t]);

  const saveDisabled = thresholdLoad !== "ready";

  if (authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (authState === "error") {
    return (
      <section className="card stack" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>Threshold settings</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the settings page.</strong>{" "}
            {authError || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  return (
    <>
      <UserToolbar />
      <h1>Threshold settings</h1>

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

      <p style={{ color: "var(--muted)" }}>
        Rule logic is transparent and editable. Classification: below minimum offers = Inconclusive;
        above winner close + margin = Winner; low interest and few sales = Weak; otherwise Promising.
      </p>
      <div className="settings">
        {FIELDS.map((f) => (
          <label key={f.key}>
            <span>
              {f.label}
              {f.format === "pct" && (
                <span className="help" style={{ marginLeft: 8 }}>
                  ({(t[f.key] * 100).toFixed(0)}%)
                </span>
              )}
            </span>
            <input
              type="number"
              step={f.step}
              min="0"
              value={t[f.key]}
              onChange={(e) => update(f.key, Number(e.target.value))}
            />
            <span className="help">{f.help}</span>
          </label>
        ))}
        <div className="toolbar">
          <button className="primary" onClick={save} disabled={saveDisabled}>Save</button>
          <button onClick={reset} disabled={saveDisabled}>Reset to defaults</button>
          {savedAt && <span style={{ color: "var(--muted)" }}>Saved at {savedAt}</span>}
        </div>
      </div>

      <h2>Confidence rules</h2>
      <p style={{ color: "var(--muted)" }}>
        Confidence is separate from classification. It answers: <em>how much should I trust this result?</em>
      </p>
      <ul className="rule-list">
        <li><span className={confClass("High")}>High</span> offers are at least 2× the minimum and no validation issues are present.</li>
        <li><span className={confClass("Low sample")}>Low sample</span> offers are below 2× the minimum — classification may shift as more data comes in.</li>
        <li><span className={confClass("Data issues")}>Data issues</span> one or more validation rules are broken (e.g. sales &gt; interested). Fix these first.</li>
      </ul>

      <h2>Rule preview using built-in sample scenarios</h2>
      <p style={{ color: "var(--muted)" }}>
        <strong>These are fixed sample scenarios, not your imported products.</strong>{" "}
        They show how the rules behave under the current thresholds.
      </p>
      <div className="cards">
        {previews.map(({ label, metrics }) => (
          <div key={label} className="card" title={metrics.classificationReason}>
            <div className="label">{label}</div>
            <div style={{ margin: "8px 0", display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span className={`badge ${metrics.classification}`}>{metrics.classification}</span>
              <span className={confClass(metrics.confidence)}>{metrics.confidence}</span>
              <span className={`ready ${metrics.readiness === "Ready" ? "ok" : "no"}`}>{metrics.readiness}</span>
            </div>
            <div style={{ color: "var(--muted)", fontSize: 12, lineHeight: 1.6 }}>
              Interest {(metrics.interestRate * 100).toFixed(0)}% · Close {(metrics.closeRate * 100).toFixed(0)}% · Margin {(metrics.marginPct * 100).toFixed(0)}%
            </div>
            <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 6, fontStyle: "italic" }}>
              {metrics.classificationReason}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
