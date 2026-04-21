"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

// Shared auth-aware toolbar for any authenticated page. Renders
// "Signed in as {displayName}" and a sign-out button; on mount it
// fetches /api/auth/me with cache: 'no-store' so stale-tab scenarios
// (see Step 1 Step 23B) redirect cleanly to /login instead of showing a
// stale signed-in identity. Returns null while loading or redirecting so
// the host page never flashes the toolbar with wrong data.
//
// Callers should also gate their own data fetches on their own session
// check; this component only handles its own render, not the host
// page's readiness.

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type State =
  | { kind: "loading" }
  | { kind: "ready"; user: AuthUser }
  | { kind: "redirecting" };

export function UserToolbar() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    // Scrub the legacy pea.adminOperator localStorage key on every
    // authenticated page load. Step 4 replaced free-text admin-operator
    // attribution with session-derived identity; this removes stale
    // values from any browser that visited pre-Step-4 /settings.
    // Idempotent (no-op if the key isn't set).
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("pea.adminOperator");
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          setState({ kind: "redirecting" });
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          // Non-401 bootstrap failure. Render null rather than guessing
          // at host-page-specific error UX. The host page's own auth
          // bootstrap will surface its own error state.
          setState({ kind: "redirecting" });
          return;
        }
        const body = (await res.json()) as { user: AuthUser };
        if (cancelled) return;
        setState({ kind: "ready", user: body.user });
      } catch {
        if (cancelled) return;
        setState({ kind: "redirecting" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const signOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
    } finally {
      router.replace("/login");
    }
  };

  if (state.kind !== "ready") {
    return null;
  }

  return (
    <div
      className="toolbar"
      style={{ justifyContent: "space-between", marginBottom: "0.5rem" }}
    >
      <span className="help-text">
        Signed in as <strong>{state.user.displayName}</strong>
      </span>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}
