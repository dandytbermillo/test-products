"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { UserToolbar } from "@/components/UserToolbar";

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type AdminUserRow = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
};

type PageState = "loading" | "ready" | "error" | "redirecting";

export default function AdminUsersPage() {
  const router = useRouter();
  const [self, setSelf] = useState<AuthUser | null>(null);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [pageError, setPageError] = useState("");
  const [users, setUsers] = useState<AdminUserRow[]>([]);

  const [formUsername, setFormUsername] = useState("");
  const [formDisplayName, setFormDisplayName] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formConfirm, setFormConfirm] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successBanner, setSuccessBanner] = useState("");

  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [busyRow, setBusyRow] = useState<string | null>(null);

  // Inline per-row reset form state. Only one row can be in reset mode
  // at a time, keyed by resetRowId.
  const [resetRowId, setResetRowId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetError, setResetError] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/admin/users", { cache: "no-store" });
    if (res.status === 401) {
      setPageState("redirecting");
      router.replace("/login");
      return;
    }
    if (res.status === 403) {
      setPageState("redirecting");
      router.replace("/daily-input");
      return;
    }
    if (res.status === 428) {
      setPageState("redirecting");
      router.replace("/change-password");
      return;
    }
    if (!res.ok) {
      setPageError(`failed to load users (${res.status})`);
      setPageState("error");
      return;
    }
    const body = (await res.json()) as AdminUserRow[];
    setUsers(body);
    setPageState("ready");
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (meRes.status === 401) {
          setPageState("redirecting");
          router.replace("/login");
          return;
        }
        if (!meRes.ok) {
          setPageError(`failed to check session (${meRes.status})`);
          setPageState("error");
          return;
        }
        const meBody = (await meRes.json()) as { user: AuthUser };
        if (cancelled) return;
        if (meBody.user.role !== "admin") {
          setPageState("redirecting");
          router.replace("/daily-input");
          return;
        }
        // Mirror /daily-input and /settings: admins on a bootstrap or
        // just-reset password rotate via /change-password before taking
        // any admin action. Without this the page would render, the
        // admin would click Create/Deactivate/Reset, and the centralized
        // requireAdmin gate would return 428 — functional but clunky.
        if (meBody.user.mustChangePassword) {
          setPageState("redirecting");
          router.replace("/change-password");
          return;
        }
        setSelf(meBody.user);
        await loadUsers();
      } catch (error) {
        if (cancelled) return;
        setPageError(error instanceof Error ? error.message : "bootstrap failed");
        setPageState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, loadUsers]);

  const passwordMismatch = formPassword.length > 0 && formPassword !== formConfirm;
  const canSubmit =
    formUsername.trim().length > 0 &&
    formDisplayName.trim().length > 0 &&
    formPassword.length >= 8 &&
    formPassword === formConfirm &&
    !submitting;

  const onCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    setSuccessBanner("");
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          username: formUsername.trim(),
          displayName: formDisplayName.trim(),
          initialPassword: formPassword,
          confirmInitialPassword: formConfirm,
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 428) {
        router.replace("/change-password");
        return;
      }
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        const msg = Array.isArray(body.details)
          ? body.details.join("; ")
          : body.error ?? `create failed (${res.status})`;
        setFormError(msg);
        return;
      }
      const created = body as AdminUserRow;
      setUsers((prev) => [...prev, created]);
      setSuccessBanner(
        `Worker ${created.displayName} created — share the temp password out of band; they will be forced to change it on first login.`,
      );
      setFormUsername("");
      setFormDisplayName("");
      setFormPassword("");
      setFormConfirm("");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "create failed");
    } finally {
      setSubmitting(false);
    }
  };

  const onDeactivate = async (user: AdminUserRow) => {
    setRowError(null);
    setBusyRow(user.id);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/deactivate`, {
        method: "PATCH",
        cache: "no-store",
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 428) {
        router.replace("/change-password");
        return;
      }
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        setRowError({
          id: user.id,
          message: body.error ?? `deactivate failed (${res.status})`,
        });
        return;
      }
      const updated = body as AdminUserRow;
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (error) {
      setRowError({
        id: user.id,
        message: error instanceof Error ? error.message : "deactivate failed",
      });
    } finally {
      setBusyRow(null);
    }
  };

  const onReactivate = async (user: AdminUserRow) => {
    setRowError(null);
    setBusyRow(user.id);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/reactivate`, {
        method: "PATCH",
        cache: "no-store",
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 428) {
        router.replace("/change-password");
        return;
      }
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        setRowError({
          id: user.id,
          message: body.error ?? `reactivate failed (${res.status})`,
        });
        return;
      }
      const updated = body as AdminUserRow;
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (error) {
      setRowError({
        id: user.id,
        message: error instanceof Error ? error.message : "reactivate failed",
      });
    } finally {
      setBusyRow(null);
    }
  };

  const openReset = (user: AdminUserRow) => {
    setResetRowId(user.id);
    setResetPassword("");
    setResetConfirm("");
    setResetError("");
    setRowError(null);
  };

  const cancelReset = () => {
    setResetRowId(null);
    setResetPassword("");
    setResetConfirm("");
    setResetError("");
  };

  const submitReset = async (user: AdminUserRow) => {
    setResetError("");
    if (resetPassword.length < 8) {
      setResetError("New password must be at least 8 characters.");
      return;
    }
    if (resetPassword !== resetConfirm) {
      setResetError("New password and confirmation do not match.");
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          newPassword: resetPassword,
          confirmNewPassword: resetConfirm,
        }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 428) {
        router.replace("/change-password");
        return;
      }
      const body = await res.json().catch(() => ({ error: "unknown error" }));
      if (!res.ok) {
        const msg = Array.isArray(body.details)
          ? body.details.join("; ")
          : body.error ?? `reset failed (${res.status})`;
        setResetError(msg);
        return;
      }
      const updated = body as AdminUserRow;
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSuccessBanner(
        `Password reset for ${updated.displayName} — share the new temp password out of band; they will be forced to change it on first login.`,
      );
      cancelReset();
    } catch (error) {
      setResetError(error instanceof Error ? error.message : "reset failed");
    } finally {
      setResetSubmitting(false);
    }
  };

  if (pageState === "loading" || pageState === "redirecting") {
    return null;
  }

  // Bootstrap failure (non-401 /api/auth/me or throw) can land us in the
  // "error" state before `self` is set. Without this branch, the guard
  // below falls through to `!self` and returns null, producing a blank
  // screen with no visible error. Same bug class as the Step 1
  // /change-password fix.
  if (pageState === "error" && !self) {
    return (
      <section className="card stack" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>Admin · Users</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the admin users page.</strong>{" "}
            {pageError || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  if (!self) {
    return null;
  }

  return (
    <>
      <UserToolbar />
      <div className="toolbar" style={{ marginBottom: "0.5rem" }}>
        <Link href="/daily-input">← Daily input</Link>
      </div>
      <h1>Admin · Users</h1>
      <p style={{ color: "var(--muted)" }}>
        Create worker accounts and deactivate existing ones. Workers receive an admin-issued temporary password and must change it on first login.
      </p>

      {pageState === "error" && (
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load users.</strong> {pageError || "Check the server connection and try again."}
          </span>
        </div>
      )}
      {successBanner && (
        <div className="banner loading" role="status">
          <span>{successBanner}</span>
        </div>
      )}

      <section className="card stack">
        <h2>Create worker</h2>
        <form onSubmit={onCreate} className="stack">
          <label>
            <span className="label-row">Username</span>
            <input
              type="text"
              value={formUsername}
              onChange={(e) => setFormUsername(e.target.value)}
              placeholder="e.g. aira"
              autoComplete="off"
              required
            />
          </label>
          <label>
            <span className="label-row">Display name</span>
            <input
              type="text"
              value={formDisplayName}
              onChange={(e) => setFormDisplayName(e.target.value)}
              placeholder="e.g. Aira"
              autoComplete="off"
              required
            />
          </label>
          <label>
            <span className="label-row">Initial password</span>
            <input
              type="password"
              value={formPassword}
              onChange={(e) => setFormPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <label>
            <span className="label-row">Confirm initial password</span>
            <input
              type="password"
              value={formConfirm}
              onChange={(e) => setFormConfirm(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          {passwordMismatch && (
            <div className="inline-save-error" role="alert">
              Passwords do not match.
            </div>
          )}
          {formError && (
            <div className="inline-save-error" role="alert">
              <strong>Could not create:</strong> {formError}
            </div>
          )}
          <div className="toolbar">
            <button type="submit" className="primary" disabled={!canSubmit}>
              {submitting ? "Creating…" : "Create worker"}
            </button>
          </div>
        </form>
      </section>

      <h2>Existing users</h2>
      {users.length === 0 ? (
        <div className="card empty-state">No users yet.</div>
      ) : (
        <div className="daily-list">
          {users.map((u) => {
            const isSelf = u.id === self.id;
            const deactivateDisable = !u.isActive || isSelf || busyRow === u.id;
            // Reset password is blocked for self, inactive, admin-role,
            // currently-mutating rows, and when another row's form is
            // already open. Mirrors the server-side gates in the route
            // so the UI never offers what the API refuses.
            const resetDisable =
              !u.isActive ||
              isSelf ||
              u.role === "admin" ||
              busyRow === u.id ||
              (resetRowId !== null && resetRowId !== u.id);
            const isResetOpen = resetRowId === u.id;
            const resetMismatch = resetPassword.length > 0 && resetPassword !== resetConfirm;
            const canSubmitReset =
              resetPassword.length >= 8 &&
              resetPassword === resetConfirm &&
              !resetSubmitting;
            return (
              <section key={u.id} className="card stack">
                <div className="entry-head">
                  <div>
                    <h3>
                      {u.displayName}
                      {isSelf && (
                        <span className="help-text" style={{ marginLeft: "0.5rem" }}>
                          (you)
                        </span>
                      )}
                    </h3>
                    <div className="help-text">
                      Username: <code>{u.username}</code> · Role: {u.role} · Status: {u.isActive ? "active" : "inactive"}
                    </div>
                    <div className="help-text">
                      Created: {u.createdAt}
                      {u.mustChangePassword && u.isActive ? " · password change pending" : ""}
                    </div>
                  </div>
                </div>
                <div className="toolbar">
                  <button
                    type="button"
                    onClick={() => void onDeactivate(u)}
                    disabled={deactivateDisable}
                  >
                    {!u.isActive ? "Inactive" : busyRow === u.id ? "Deactivating…" : "Deactivate"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onReactivate(u)}
                    disabled={u.isActive || isSelf || busyRow === u.id}
                  >
                    {u.isActive ? "Active" : busyRow === u.id ? "Reactivating…" : "Reactivate"}
                  </button>
                  <button
                    type="button"
                    onClick={() => openReset(u)}
                    disabled={resetDisable || isResetOpen}
                  >
                    Reset password
                  </button>
                </div>
                {isResetOpen && (
                  <div className="stack">
                    <label>
                      <span className="label-row">New password</span>
                      <input
                        type="password"
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        autoComplete="new-password"
                        minLength={8}
                        required
                        autoFocus
                      />
                    </label>
                    <label>
                      <span className="label-row">Confirm new password</span>
                      <input
                        type="password"
                        value={resetConfirm}
                        onChange={(e) => setResetConfirm(e.target.value)}
                        autoComplete="new-password"
                        minLength={8}
                        required
                      />
                    </label>
                    {resetMismatch && (
                      <div className="inline-save-error" role="alert">
                        Passwords do not match.
                      </div>
                    )}
                    {resetError && (
                      <div className="inline-save-error" role="alert">
                        <strong>Could not reset:</strong> {resetError}
                      </div>
                    )}
                    <div className="toolbar">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => void submitReset(u)}
                        disabled={!canSubmitReset}
                      >
                        {resetSubmitting ? "Saving…" : "Save new password"}
                      </button>
                      <button
                        type="button"
                        onClick={cancelReset}
                        disabled={resetSubmitting}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {rowError && rowError.id === u.id && (
                  <div className="inline-save-error" role="alert">
                    <strong>Could not update user:</strong> {rowError.message}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
