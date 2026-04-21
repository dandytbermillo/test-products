"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type AuthState = "loading" | "ready" | "redirecting" | "error";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Mount-time auth gate. cache: 'no-store' is essential so we don't reuse
  // a stale 200 from before a logout in another tab (matches the plan's
  // route-protection rule for /change-password).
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
          // Non-401 bootstrap failure (e.g., 500). Surface the error
          // instead of leaving the page in 'loading' forever, which
          // would render a blank screen per the null-return guard below.
          setError(`failed to check session (${res.status})`);
          setAuthState("error");
          return;
        }
        setAuthState("ready");
      } catch {
        if (cancelled) return;
        setError("Could not reach the server. Try again.");
        setAuthState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({ error: "change failed" }))) as {
          error?: string;
        };
        setError(body.error ?? "change failed");
        return;
      }
      router.replace("/daily-input");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (authState === "error") {
    return (
      <section className="card stack" style={{ maxWidth: "24rem", margin: "2rem auto" }}>
        <h1>Change password</h1>
        <div className="banner error" role="alert">
          <span>
            <strong>Could not load the change-password page.</strong>{" "}
            {error || "Check the server connection and try again."}
          </span>
        </div>
      </section>
    );
  }

  return (
    <section className="card stack" style={{ maxWidth: "24rem", margin: "2rem auto" }}>
      <h1>Change password</h1>
      <p className="help-text">
        Choose a new password. You must do this before continuing to the rest of the app on an admin-issued temporary password.
      </p>
      <form onSubmit={onSubmit} className="stack">
        <label>
          <span className="label-row">Current password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            autoFocus
          />
        </label>
        <label>
          <span className="label-row">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        <label>
          <span className="label-row">Confirm new password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        {error && (
          <div className="inline-save-error" role="alert">
            {error}
          </div>
        )}
        <div className="toolbar">
          <button type="submit" className="primary" disabled={submitting}>
            {submitting ? "Saving…" : "Update password"}
          </button>
        </div>
      </form>
    </section>
  );
}
