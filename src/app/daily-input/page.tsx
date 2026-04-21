"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FieldHelp, FieldHelpProvider } from "@/components/FieldHelp";
import { UserToolbar } from "@/components/UserToolbar";
import type { ProductExperiment } from "@/lib/db/experiments";
import type { DailyObservation } from "@/lib/db/observations";

// Tooltip copy is identical across experiment cards — defined once and
// reused. Only the id suffix varies per product row so aria-describedby
// targets the right node. The Worker/operator tooltip was removed when
// attribution moved from a free-text input to the authenticated session.
const WORKER_HELP = {
  date: {
    title: "Date",
    description: "The day these counts were observed in the store.",
    example: "If you are recording what happened on April 19, choose 2026-04-19.",
  },
  offers: {
    title: "Offers",
    description: "Number of times the product was actively shown, suggested, or offered to shoppers that day.",
    example: "If staff suggested Red Bull to 12 shoppers, enter 12.",
  },
  interested: {
    title: "Interested",
    description: "Number of shoppers who showed interest after the offer.",
    example: "If 12 shoppers were offered the product and 5 asked about it or considered it, enter 5.",
  },
  quotes: {
    title: "Quotes",
    description: "Number of shoppers who asked the price or requested enough detail to evaluate buying.",
    example: "If 3 shoppers asked \u201CHow much is it?\u201D, enter 3.",
  },
  sales: {
    title: "Sales",
    description: "Number of completed purchase transactions for this product that day.",
    example: "If 4 separate purchases included this product, enter 4.",
  },
  units: {
    title: "Units sold",
    description: "Total quantity sold, including multi-unit purchases.",
    example: "If one shopper bought 2 cans and another bought 1 can, enter 3.",
  },
  note: {
    title: "Worker note",
    description: "Short context that explains what affected today's result.",
    example: "Out of stock for 2 hours, or Customers said price felt high.",
  },
} as const;

type LoadState = "loading" | "ready" | "error";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type EntryDraft = {
  observationId?: string;
  offers: number;
  interested: number;
  quotes: number;
  sales: number;
  unitsSold: number;
  workerNotes: string;
};

function todayLocal(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function blankEntry(existing?: DailyObservation): EntryDraft {
  return {
    observationId: existing?.id,
    offers: existing?.offers ?? 0,
    interested: existing?.interested ?? 0,
    quotes: existing?.quotes ?? 0,
    sales: existing?.sales ?? 0,
    unitsSold: existing?.unitsSold ?? 0,
    workerNotes: existing?.workerNotes ?? "",
  };
}

export default function DailyInputPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayLocal);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState("");
  // Per-card save error so the message renders next to the Save button that
  // failed, not as a banner at the top of the page that's off-screen when the
  // user is scrolled down on a card.
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [experiments, setExperiments] = useState<ProductExperiment[]>([]);
  const [entries, setEntries] = useState<Record<string, EntryDraft>>({});

  const reload = useCallback(async (date: string) => {
    setLoadState("loading");
    setLoadError("");
    setSavedMessage("");
    try {
      const [expRes, obsRes] = await Promise.all([
        fetch(`/api/experiments?activeOn=${date}`, { cache: "no-store" }),
        fetch(`/api/daily-observations?date=${date}`, { cache: "no-store" }),
      ]);
      if (!expRes.ok) throw new Error(`failed to load experiments (${expRes.status})`);
      if (!obsRes.ok) throw new Error(`failed to load daily observations (${obsRes.status})`);
      const experimentRows = (await expRes.json()) as ProductExperiment[];
      const observationRows = (await obsRes.json()) as DailyObservation[];
      const byExperiment = new Map(observationRows.map((row) => [row.experimentId, row]));
      const nextEntries = Object.fromEntries(
        experimentRows.map((experiment) => [experiment.id, blankEntry(byExperiment.get(experiment.id))]),
      );
      setExperiments(experimentRows);
      setEntries(nextEntries);
      setLoadState("ready");
    } catch (error) {
      console.error(error);
      setLoadError(error instanceof Error ? error.message : "failed to load daily input");
      setExperiments([]);
      setEntries({});
      setLoadState("error");
    }
  }, []);

  // Auth bootstrap: read /api/auth/me with cache: 'no-store' so we do not
  // reuse a stale response after logout, admin deactivation, or a
  // password-change-in-another-tab. On 401 redirect to /login; on
  // mustChangePassword redirect to /change-password.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          setLoadError(`failed to check session (${res.status})`);
          setLoadState("error");
          return;
        }
        const body = (await res.json()) as { user: AuthUser };
        if (cancelled) return;
        if (body.user.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        setUser(body.user);
      } catch (error) {
        if (cancelled) return;
        console.error(error);
        setLoadError(error instanceof Error ? error.message : "failed to check session");
        setLoadState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!user) return;
    void reload(selectedDate);
  }, [user, selectedDate, reload]);

  const activeCountLabel = useMemo(() => {
    if (experiments.length === 1) return "1 active experiment";
    return `${experiments.length} active experiments`;
  }, [experiments.length]);

  const updateEntry = (experimentId: string, field: keyof EntryDraft, value: string | number) => {
    setEntries((prev) => ({
      ...prev,
      [experimentId]: {
        ...(prev[experimentId] ?? blankEntry()),
        [field]: value,
      },
    }));
    // Editing the errored card clears its inline error so the user sees their
    // correction take effect before re-clicking Save.
    setSaveError((prev) => (prev && prev.id === experimentId ? null : prev));
  };

  const saveEntry = async (experimentId: string) => {
    const draft = entries[experimentId];
    if (!draft) return;
    setSavingId(experimentId);
    setSaveError(null);
    setSavedMessage("");
    try {
      const res = await fetch("/api/daily-observations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          experimentId,
          observationDate: selectedDate,
          offers: draft.offers,
          interested: draft.interested,
          quotes: draft.quotes,
          sales: draft.sales,
          unitsSold: draft.unitsSold,
          workerNotes: draft.workerNotes,
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        const message = Array.isArray(body.details) ? body.details.join("; ") : body.error ?? `save failed (${res.status})`;
        throw new Error(message);
      }
      setEntries((prev) => ({
        ...prev,
        [experimentId]: blankEntry(body as DailyObservation),
      }));
      setSavedMessage("Daily observation saved.");
    } catch (error) {
      setSaveError({
        id: experimentId,
        message: error instanceof Error ? error.message : "save failed",
      });
    } finally {
      setSavingId(null);
    }
  };

  // Render an empty shell while bootstrapping so the signed-out view is
  // never flashed before the /login redirect fires.
  if (!user) {
    return (
      <FieldHelpProvider>
        {loadState === "error" && (
          <div className="banner error" role="alert">
            <span>
              <strong>Could not load daily input data.</strong>{" "}
              {loadError || "Check the server connection and try again."}
            </span>
          </div>
        )}
      </FieldHelpProvider>
    );
  }

  return (
    <FieldHelpProvider>
      <UserToolbar />
      <h1>Daily input</h1>
      <p style={{ color: "var(--muted)" }}>
        Worker-facing page for entering one day&apos;s observed counts per active product experiment. Data saves to Postgres immediately. Admins define experiments on{" "}
        <Link href="/experiments">Experiment setup</Link>.
      </p>

      {loadState === "loading" && (
        <div className="banner loading" role="status">
          <span>Loading active experiments and saved observations…</span>
        </div>
      )}
      {loadState === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load daily input data.</strong>{" "}
            {loadError || "Check the server connection and try again."}
          </span>
        </div>
      )}
      {savedMessage && (
        <div className="banner loading" role="status">
          <span>{savedMessage}</span>
        </div>
      )}

      <div className="daily-grid">
        <section className="card stack">
          <h2>Worker entry</h2>
          <label>
            <span className="label-row">
              Date
              <FieldHelp id="fh-date" {...WORKER_HELP.date} />
            </span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              aria-describedby="fh-date"
            />
          </label>
          <div className="help-text">
            Saved rows are keyed by experiment + date + signed-in worker. Re-saving the same day updates your own row instead of creating duplicates.
          </div>
        </section>
      </div>

      <h2>{activeCountLabel} on {selectedDate}</h2>
      {loadState === "ready" && experiments.length === 0 && (
        <div className="card empty-state">
          No experiments are active on this date yet. Ask an admin to create one on <Link href="/experiments">Experiment setup</Link> or pick another date inside an existing test window.
        </div>
      )}

      <div className="daily-list">
        {experiments.map((experiment) => {
          const draft = entries[experiment.id] ?? blankEntry();
          // Disambiguation rule per the identity plan: when the same
          // normalized product name has more than one active run on
          // the selected date, show the testCode subtitle so workers
          // can tell the cards apart. Normalization matches the
          // compound-filter rule already used server-side (case-
          // insensitive trim), so "Coke" and "coke" count as the same
          // product.
          const normalizedName = experiment.productName.trim().toLowerCase();
          const sameNameCount = experiments.reduce((acc, other) => {
            return other.productName.trim().toLowerCase() === normalizedName ? acc + 1 : acc;
          }, 0);
          const showTestCode = sameNameCount > 1;
          return (
            <section key={experiment.id} className="card stack">
              <div className="entry-head">
                <div>
                  <h3>{experiment.productName}</h3>
                  {showTestCode && (
                    <div className="help-text">
                      Test code: <code>{experiment.testCode}</code> · {experiment.testName}
                    </div>
                  )}
                  <div className="help-text">
                    {experiment.sku} · {experiment.category || "Uncategorized"} · {experiment.channel || "No channel"}
                  </div>
                  <div className="help-text">
                    Window: {experiment.testPeriodStart} to {experiment.testPeriodEnd}
                  </div>
                </div>
                <span className="badge Inconclusive">{experiment.inputMode}</span>
              </div>

              <div className="entry-fields">
                <label>
                  <span className="label-row">
                    Offers
                    <FieldHelp id={`fh-offers-${experiment.id}`} {...WORKER_HELP.offers} />
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.offers}
                    onChange={(e) => updateEntry(experiment.id, "offers", Number(e.target.value))}
                    aria-describedby={`fh-offers-${experiment.id}`}
                  />
                </label>
                <label>
                  <span className="label-row">
                    Interested
                    <FieldHelp id={`fh-interested-${experiment.id}`} {...WORKER_HELP.interested} />
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.interested}
                    onChange={(e) => updateEntry(experiment.id, "interested", Number(e.target.value))}
                    aria-describedby={`fh-interested-${experiment.id}`}
                  />
                </label>
                <label>
                  <span className="label-row">
                    Quotes
                    <FieldHelp id={`fh-quotes-${experiment.id}`} {...WORKER_HELP.quotes} />
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.quotes}
                    onChange={(e) => updateEntry(experiment.id, "quotes", Number(e.target.value))}
                    aria-describedby={`fh-quotes-${experiment.id}`}
                  />
                </label>
                <label>
                  <span className="label-row">
                    Sales
                    <FieldHelp id={`fh-sales-${experiment.id}`} {...WORKER_HELP.sales} />
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.sales}
                    onChange={(e) => updateEntry(experiment.id, "sales", Number(e.target.value))}
                    aria-describedby={`fh-sales-${experiment.id}`}
                  />
                </label>
                <label>
                  <span className="label-row">
                    Units sold
                    <FieldHelp id={`fh-units-${experiment.id}`} {...WORKER_HELP.units} />
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={draft.unitsSold}
                    onChange={(e) => updateEntry(experiment.id, "unitsSold", Number(e.target.value))}
                    aria-describedby={`fh-units-${experiment.id}`}
                  />
                </label>
              </div>

              <label>
                <span className="label-row">
                  Worker note
                  <FieldHelp id={`fh-note-${experiment.id}`} {...WORKER_HELP.note} />
                </span>
                <textarea
                  rows={3}
                  value={draft.workerNotes}
                  onChange={(e) => updateEntry(experiment.id, "workerNotes", e.target.value)}
                  placeholder="What happened today? Any objections or unusual context?"
                  aria-describedby={`fh-note-${experiment.id}`}
                />
              </label>

              <div className="toolbar">
                <button
                  className="primary"
                  onClick={() => void saveEntry(experiment.id)}
                  disabled={savingId === experiment.id}
                >
                  {savingId === experiment.id ? "Saving..." : draft.observationId ? "Update daily row" : "Save daily row"}
                </button>
                <span className="help-text">
                  {draft.observationId ? "Existing row loaded for this date." : "No saved row yet for this date."}
                </span>
              </div>
              {saveError && saveError.id === experiment.id && (
                <div className="inline-save-error" role="alert">
                  <strong>Could not save:</strong> {saveError.message}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </FieldHelpProvider>
  );
}
