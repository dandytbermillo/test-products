"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FieldHelp, FieldHelpProvider } from "@/components/FieldHelp";
import type { ProductExperiment } from "@/lib/db/experiments";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type AuthState = "loading" | "ready" | "redirecting" | "error";

// Shared tooltip copy for both the create form and the inline edit form.
// Ids differ (fh-create-* vs fh-edit-*) so both forms can coexist on screen
// without aria-describedby collisions; copy is identical.
const ADMIN_HELP = {
  productName: {
    title: "Product name",
    description: "Customer-facing name of the product being tested.",
    example: "Red Bull 250ml",
  },
  sku: {
    title: "SKU",
    description: "Internal stock or catalog identifier for the product.",
    example: "10003",
  },
  category: {
    title: "Category",
    description: "Broad product family used to group similar products in review.",
    example: "Drinks, Snacks, or Hot food",
  },
  channel: {
    title: "Channel",
    description: "Where or how the product is being offered during the test.",
    example: "Store, Counter, or Phone order",
  },
  salesperson: {
    title: "Salesperson",
    description: "Person or owner of the experiment context, usually the staff member or rep running it. Separate from the daily worker on duty.",
    example: "Maya",
  },
  customerSegment: {
    title: "Segment",
    description: "The customer group this test is mainly aimed at.",
    example: "Students, Commuters, or Office workers",
  },
  testPeriodStart: {
    title: "Test start",
    description: "First date workers are allowed to record daily observations for this experiment.",
    example: "If the test begins Monday, set that Monday as the start date.",
  },
  testPeriodEnd: {
    title: "Test end",
    description: "Last date workers are allowed to record daily observations for this experiment.",
    example: "If the test runs for one week ending Sunday, set that Sunday as the end date.",
  },
  price: {
    title: "Price",
    description: "Selling price per unit during the experiment.",
    example: "If one can is sold for $2.50, enter 2.50.",
  },
  unitCost: {
    title: "Unit cost",
    description: "Cost to the business per unit sold.",
    example: "If one can costs $1.40 to stock, enter 1.40.",
  },
  adminNotes: {
    title: "Admin notes",
    description: "Setup or review context that admins want carried into the analyzer.",
    example: "Placed near checkout for impulse purchase test",
  },
} as const;

type LoadState = "loading" | "ready" | "error";

type ExperimentDraft = {
  testName: string;
  productName: string;
  sku: string;
  category: string;
  salesperson: string;
  customerSegment: string;
  channel: string;
  testPeriodStart: string;
  testPeriodEnd: string;
  price: number;
  unitCost: number;
  adminNotes: string;
};

function todayLocal(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function emptyExperiment(date: string): ExperimentDraft {
  return {
    testName: "",
    productName: "",
    sku: "",
    category: "",
    salesperson: "",
    customerSegment: "",
    channel: "Store",
    testPeriodStart: date,
    testPeriodEnd: date,
    price: 0,
    unitCost: 0,
    adminNotes: "",
  };
}

export default function ExperimentsPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [authError, setAuthError] = useState("");
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [experiments, setExperiments] = useState<ProductExperiment[]>([]);
  const [experimentDraft, setExperimentDraft] = useState<ExperimentDraft>(() => emptyExperiment(todayLocal()));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ExperimentDraft | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const reload = async () => {
    setLoadState("loading");
    setLoadError("");
    try {
      const res = await fetch("/api/experiments", { cache: "no-store" });
      if (!res.ok) throw new Error(`failed to load experiments (${res.status})`);
      const rows = (await res.json()) as ProductExperiment[];
      setExperiments(rows);
      setLoadState("ready");
    } catch (error) {
      console.error(error);
      setLoadError(error instanceof Error ? error.message : "failed to load experiments");
      setExperiments([]);
      setLoadState("error");
    }
  };

  useEffect(() => {
    if (authState !== "ready") return;
    void reload();
  }, [authState]);

  const experimentCountLabel = useMemo(() => {
    if (experiments.length === 1) return "1 experiment";
    return `${experiments.length} experiments`;
  }, [experiments.length]);

  const beginEdit = (experiment: ProductExperiment) => {
    setEditingId(experiment.id);
    setEditDraft({
      testName: experiment.testName,
      productName: experiment.productName,
      sku: experiment.sku,
      category: experiment.category,
      salesperson: experiment.salesperson,
      customerSegment: experiment.customerSegment,
      channel: experiment.channel,
      testPeriodStart: experiment.testPeriodStart,
      testPeriodEnd: experiment.testPeriodEnd,
      price: experiment.price,
      unitCost: experiment.unitCost,
      adminNotes: experiment.adminNotes,
    });
    setSaveError("");
    setSavedMessage("");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
  };

  const saveEdit = async (id: string) => {
    if (!editDraft) return;
    setBusyId(id);
    setSaveError("");
    setSavedMessage("");
    try {
      // Intentionally omit inputMode: it is not editable in this release.
      // API rejects with: "inputMode cannot be changed in this release".
      const res = await fetch(`/api/experiments/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(editDraft),
      });
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        // Surface body.error verbatim (including the locked "inputMode cannot
        // be changed in this release" wording if ever hit). Do not override.
        const message = Array.isArray(body.details) ? body.details.join("; ") : body.error ?? `update failed (${res.status})`;
        throw new Error(message);
      }
      setSavedMessage("Experiment updated.");
      setEditingId(null);
      setEditDraft(null);
      await reload();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "failed to update experiment");
    } finally {
      setBusyId(null);
    }
  };

  const deleteExperiment = async (experiment: ProductExperiment) => {
    const ok = window.confirm(
      `Delete experiment "${experiment.productName}" (${experiment.sku})?\n\n` +
        `This will also remove every daily observation recorded against it. ` +
        `This cannot be undone.`,
    );
    if (!ok) return;
    setBusyId(experiment.id);
    setSaveError("");
    setSavedMessage("");
    try {
      const res = await fetch(`/api/experiments/${experiment.id}`, {
        method: "DELETE",
        cache: "no-store",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({ error: "unknown error" }));
        throw new Error(body.error ?? `delete failed (${res.status})`);
      }
      setSavedMessage("Experiment deleted.");
      if (editingId === experiment.id) {
        setEditingId(null);
        setEditDraft(null);
      }
      await reload();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "failed to delete experiment");
    } finally {
      setBusyId(null);
    }
  };

  const createExperiment = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError("");
    setSavedMessage("");
    setIsSaving(true);
    try {
      const res = await fetch("/api/experiments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          ...experimentDraft,
          inputMode: "dailyRollup",
        }),
      });
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        const message = Array.isArray(body.details) ? body.details.join("; ") : body.error ?? `create failed (${res.status})`;
        throw new Error(message);
      }
      const resetDate = todayLocal();
      setExperimentDraft(emptyExperiment(resetDate));
      setSavedMessage("Experiment created.");
      await reload();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "failed to create experiment");
    } finally {
      setIsSaving(false);
    }
  };

  if (authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (authState === "error") {
    return (
      <section className="card stack" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>Experiment setup</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the experiments page.</strong>{" "}
            {authError || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  return (
    <FieldHelpProvider>
      <h1>Experiment setup</h1>
      <p style={{ color: "var(--muted)" }}>
        Admin-owned page for defining experiment metadata and test windows. Workers record daily counts on{" "}
        <Link href="/daily-input">Daily input</Link>.
      </p>

      {loadState === "loading" && (
        <div className="banner loading" role="status">
          <span>Loading experiments…</span>
        </div>
      )}
      {loadState === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load experiments.</strong>{" "}
            {loadError || "Check the server connection and try again."}
          </span>
        </div>
      )}
      {saveError && (
        <div className="banner error" role="alert">
          <span><strong>Experiment operation failed.</strong> {saveError}</span>
        </div>
      )}
      {savedMessage && (
        <div className="banner loading" role="status">
          <span>{savedMessage}</span>
        </div>
      )}

      <div className="daily-grid">
        <section className="card stack">
          <h2>Create daily-rollup experiment</h2>
          <p className="help-text">
            Define the product, context, and test window first. Daily worker rows can only be saved inside this window.
          </p>
          <form className="stack" onSubmit={createExperiment}>
            <label>
              <span className="label-row">Test name</span>
              <input
                type="text"
                value={experimentDraft.testName}
                onChange={(e) => setExperimentDraft((prev) => ({ ...prev, testName: e.target.value }))}
                placeholder="e.g. April Front Counter Drinks Test"
                maxLength={120}
                required
              />
              <span className="help-text">
                Human-readable label for this run. Max 120 characters. A stable system testCode is generated automatically.
              </span>
            </label>
            <label>
              <span className="label-row">
                Product name
                <FieldHelp id="fh-create-productName" {...ADMIN_HELP.productName} />
              </span>
              <input
                type="text"
                value={experimentDraft.productName}
                onChange={(e) => setExperimentDraft((prev) => ({ ...prev, productName: e.target.value }))}
                aria-describedby="fh-create-productName"
              />
            </label>
            <label>
              <span className="label-row">
                SKU
                <FieldHelp id="fh-create-sku" {...ADMIN_HELP.sku} />
              </span>
              <input
                type="text"
                value={experimentDraft.sku}
                onChange={(e) => setExperimentDraft((prev) => ({ ...prev, sku: e.target.value }))}
                aria-describedby="fh-create-sku"
              />
            </label>
            <div className="two-col">
              <label>
                <span className="label-row">
                  Category
                  <FieldHelp id="fh-create-category" {...ADMIN_HELP.category} />
                </span>
                <input
                  type="text"
                  value={experimentDraft.category}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, category: e.target.value }))}
                  aria-describedby="fh-create-category"
                />
              </label>
              <label>
                <span className="label-row">
                  Channel
                  <FieldHelp id="fh-create-channel" {...ADMIN_HELP.channel} />
                </span>
                <input
                  type="text"
                  value={experimentDraft.channel}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, channel: e.target.value }))}
                  aria-describedby="fh-create-channel"
                />
              </label>
              <label>
                <span className="label-row">
                  Salesperson
                  <FieldHelp id="fh-create-salesperson" {...ADMIN_HELP.salesperson} />
                </span>
                <input
                  type="text"
                  value={experimentDraft.salesperson}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, salesperson: e.target.value }))}
                  aria-describedby="fh-create-salesperson"
                />
              </label>
              <label>
                <span className="label-row">
                  Segment
                  <FieldHelp id="fh-create-customerSegment" {...ADMIN_HELP.customerSegment} />
                </span>
                <input
                  type="text"
                  value={experimentDraft.customerSegment}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, customerSegment: e.target.value }))}
                  aria-describedby="fh-create-customerSegment"
                />
              </label>
              <label>
                <span className="label-row">
                  Test start
                  <FieldHelp id="fh-create-testPeriodStart" {...ADMIN_HELP.testPeriodStart} />
                </span>
                <input
                  type="date"
                  value={experimentDraft.testPeriodStart}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, testPeriodStart: e.target.value }))}
                  aria-describedby="fh-create-testPeriodStart"
                />
              </label>
              <label>
                <span className="label-row">
                  Test end
                  <FieldHelp id="fh-create-testPeriodEnd" {...ADMIN_HELP.testPeriodEnd} />
                </span>
                <input
                  type="date"
                  value={experimentDraft.testPeriodEnd}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, testPeriodEnd: e.target.value }))}
                  aria-describedby="fh-create-testPeriodEnd"
                />
              </label>
              <label>
                <span className="label-row">
                  Price
                  <FieldHelp id="fh-create-price" {...ADMIN_HELP.price} />
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={experimentDraft.price}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, price: Number(e.target.value) }))}
                  aria-describedby="fh-create-price"
                />
              </label>
              <label>
                <span className="label-row">
                  Unit cost
                  <FieldHelp id="fh-create-unitCost" {...ADMIN_HELP.unitCost} />
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={experimentDraft.unitCost}
                  onChange={(e) => setExperimentDraft((prev) => ({ ...prev, unitCost: Number(e.target.value) }))}
                  aria-describedby="fh-create-unitCost"
                />
              </label>
            </div>
            <label>
              <span className="label-row">
                Admin notes
                <FieldHelp id="fh-create-adminNotes" {...ADMIN_HELP.adminNotes} />
              </span>
              <textarea
                rows={3}
                value={experimentDraft.adminNotes}
                onChange={(e) => setExperimentDraft((prev) => ({ ...prev, adminNotes: e.target.value }))}
                aria-describedby="fh-create-adminNotes"
              />
            </label>
            <div className="toolbar">
              <button className="primary" type="submit" disabled={isSaving}>
                {isSaving ? "Creating..." : "Create experiment"}
              </button>
              <span className="help-text">
                Stored as <code>dailyRollup</code>. Daily rows are captured separately on the worker page.
              </span>
            </div>
          </form>
        </section>

        <section className="card stack">
          <h2>Workflow</h2>
          <div className="help-text">
            1. Create the experiment here with a valid test window.
          </div>
          <div className="help-text">
            2. Workers use <Link href="/daily-input">Daily input</Link> to log one row per date and operator.
          </div>
          <div className="help-text">
            3. Admin rollups come from the summed daily rows, not from manually re-entered totals.
          </div>
        </section>
      </div>

      <h2>{experimentCountLabel}</h2>
      {loadState === "ready" && experiments.length === 0 && (
        <div className="card empty-state">
          No experiments created yet.
        </div>
      )}

      <div className="daily-list">
        {experiments.map((experiment) => {
          const isEditing = editingId === experiment.id;
          const isBusy = busyId === experiment.id;
          return (
            <section key={experiment.id} className="card stack">
              <div className="entry-head">
                <div>
                  <h3>{experiment.testName}</h3>
                  <div className="help-text">
                    Product: <strong>{experiment.productName}</strong> · Test code: <code>{experiment.testCode}</code>
                  </div>
                  <div className="help-text">
                    {experiment.sku} · {experiment.category || "Uncategorized"} · {experiment.channel || "No channel"}
                  </div>
                  <div className="help-text">
                    Window: {experiment.testPeriodStart} to {experiment.testPeriodEnd}
                  </div>
                  <div className="help-text">
                    Salesperson: {experiment.salesperson || "(unassigned)"} · Segment: {experiment.customerSegment || "(unassigned)"}
                  </div>
                </div>
                <span className="badge Inconclusive" title="Input mode is read-only in this release.">
                  {experiment.inputMode}
                </span>
              </div>

              {isEditing && editDraft ? (
                <>
                  <label>
                    <span className="label-row">Test name</span>
                    <input
                      type="text"
                      value={editDraft.testName}
                      onChange={(e) => setEditDraft({ ...editDraft, testName: e.target.value })}
                      maxLength={120}
                      required
                    />
                    <span className="help-text">
                      Test code <code>{experiment.testCode}</code> is immutable and cannot be edited.
                    </span>
                  </label>
                  <div className="two-col">
                    <label>
                      <span className="label-row">
                        Product name
                        <FieldHelp id="fh-edit-productName" {...ADMIN_HELP.productName} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.productName}
                        onChange={(e) => setEditDraft({ ...editDraft, productName: e.target.value })}
                        aria-describedby="fh-edit-productName"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        SKU
                        <FieldHelp id="fh-edit-sku" {...ADMIN_HELP.sku} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.sku}
                        onChange={(e) => setEditDraft({ ...editDraft, sku: e.target.value })}
                        aria-describedby="fh-edit-sku"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Category
                        <FieldHelp id="fh-edit-category" {...ADMIN_HELP.category} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.category}
                        onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })}
                        aria-describedby="fh-edit-category"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Channel
                        <FieldHelp id="fh-edit-channel" {...ADMIN_HELP.channel} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.channel}
                        onChange={(e) => setEditDraft({ ...editDraft, channel: e.target.value })}
                        aria-describedby="fh-edit-channel"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Salesperson
                        <FieldHelp id="fh-edit-salesperson" {...ADMIN_HELP.salesperson} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.salesperson}
                        onChange={(e) => setEditDraft({ ...editDraft, salesperson: e.target.value })}
                        aria-describedby="fh-edit-salesperson"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Segment
                        <FieldHelp id="fh-edit-customerSegment" {...ADMIN_HELP.customerSegment} />
                      </span>
                      <input
                        type="text"
                        value={editDraft.customerSegment}
                        onChange={(e) => setEditDraft({ ...editDraft, customerSegment: e.target.value })}
                        aria-describedby="fh-edit-customerSegment"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Test start
                        <FieldHelp id="fh-edit-testPeriodStart" {...ADMIN_HELP.testPeriodStart} />
                      </span>
                      <input
                        type="date"
                        value={editDraft.testPeriodStart}
                        onChange={(e) => setEditDraft({ ...editDraft, testPeriodStart: e.target.value })}
                        aria-describedby="fh-edit-testPeriodStart"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Test end
                        <FieldHelp id="fh-edit-testPeriodEnd" {...ADMIN_HELP.testPeriodEnd} />
                      </span>
                      <input
                        type="date"
                        value={editDraft.testPeriodEnd}
                        onChange={(e) => setEditDraft({ ...editDraft, testPeriodEnd: e.target.value })}
                        aria-describedby="fh-edit-testPeriodEnd"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Price
                        <FieldHelp id="fh-edit-price" {...ADMIN_HELP.price} />
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editDraft.price}
                        onChange={(e) => setEditDraft({ ...editDraft, price: Number(e.target.value) })}
                        aria-describedby="fh-edit-price"
                      />
                    </label>
                    <label>
                      <span className="label-row">
                        Unit cost
                        <FieldHelp id="fh-edit-unitCost" {...ADMIN_HELP.unitCost} />
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editDraft.unitCost}
                        onChange={(e) => setEditDraft({ ...editDraft, unitCost: Number(e.target.value) })}
                        aria-describedby="fh-edit-unitCost"
                      />
                    </label>
                  </div>
                  <label>
                    <span className="label-row">
                      Admin notes
                      <FieldHelp id="fh-edit-adminNotes" {...ADMIN_HELP.adminNotes} />
                    </span>
                    <textarea
                      rows={3}
                      value={editDraft.adminNotes}
                      onChange={(e) => setEditDraft({ ...editDraft, adminNotes: e.target.value })}
                      aria-describedby="fh-edit-adminNotes"
                    />
                  </label>
                  <div className="help-text">
                    Narrowing the test window is allowed, but any daily observations outside the new window
                    stay in the database and stop counting in admin rollups. This is intentional, not data loss.
                  </div>
                  <div className="toolbar">
                    <button
                      className="primary"
                      onClick={() => void saveEdit(experiment.id)}
                      disabled={isBusy}
                    >
                      {isBusy ? "Saving..." : "Save changes"}
                    </button>
                    <button onClick={cancelEdit} disabled={isBusy}>Cancel</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="two-col">
                    <div className="help-text">Price: {experiment.price.toFixed(2)}</div>
                    <div className="help-text">Unit cost: {experiment.unitCost.toFixed(2)}</div>
                  </div>
                  {experiment.adminNotes && (
                    <div>
                      <div className="help-text">Admin notes</div>
                      <div>{experiment.adminNotes}</div>
                    </div>
                  )}
                  <div className="toolbar">
                    <button onClick={() => beginEdit(experiment)} disabled={isBusy}>Edit</button>
                    <button
                      className="danger"
                      onClick={() => void deleteExperiment(experiment)}
                      disabled={isBusy}
                    >
                      {isBusy ? "Working..." : "Delete"}
                    </button>
                  </div>
                </>
              )}
            </section>
          );
        })}
      </div>
    </FieldHelpProvider>
  );
}
