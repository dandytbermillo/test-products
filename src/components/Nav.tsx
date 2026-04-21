"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// Role-aware top navigation (Step 6 decisions 8 and 9).
//
// Rules:
//   loading / unauthenticated → no privileged app links (avoids the
//     "flash admin links, then redirect wall" UX from the static nav).
//   worker → Daily input only.
//   admin + mustChangePassword → Change password only. Admin cannot use
//     other privileged surfaces until they rotate, so advertising them
//     in the header would be misleading.
//   admin + normal → full admin nav.
//
// Fetches /api/auth/me once on mount, with cache: 'no-store'. Re-checks
// on client-side pathname change so a post-login navigation immediately
// reflects the new role (rather than showing the anonymous header until
// a full reload). Sign-out page wipes the role client-side via a
// navigation, so this re-fetch reliably updates the header.

type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "worker" | "admin";
  mustChangePassword: boolean;
};

type NavState =
  | { kind: "loading" }
  | { kind: "anonymous" }
  | { kind: "worker" }
  | { kind: "admin" }
  | { kind: "must-change-password" };

const AUTH_FREE_PATHS = new Set(["/login", "/change-password"]);

export function Nav() {
  const pathname = usePathname();
  const [state, setState] = useState<NavState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          setState({ kind: "anonymous" });
          return;
        }
        if (!res.ok) {
          setState({ kind: "anonymous" });
          return;
        }
        const body = (await res.json()) as { user: AuthUser };
        if (cancelled) return;
        if (body.user.mustChangePassword) {
          setState({ kind: "must-change-password" });
        } else if (body.user.role === "admin") {
          setState({ kind: "admin" });
        } else {
          setState({ kind: "worker" });
        }
      } catch {
        if (cancelled) return;
        setState({ kind: "anonymous" });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Re-run when the path changes so login → daily-input updates the
    // header without a reload.
  }, [pathname]);

  // On /login and /change-password, keep the nav minimal (no privileged
  // links). The auth-free pages are intentionally sparse — a full admin
  // header there is visually noisy for a user who isn't supposed to be
  // clicking around yet.
  if (pathname && AUTH_FREE_PATHS.has(pathname)) {
    return null;
  }

  if (state.kind === "loading" || state.kind === "anonymous") {
    return null;
  }

  if (state.kind === "must-change-password") {
    return (
      <nav>
        <Link href="/change-password">Change password</Link>
      </nav>
    );
  }

  if (state.kind === "worker") {
    return (
      <nav>
        <Link href="/daily-input">Daily input</Link>
      </nav>
    );
  }

  // admin
  return (
    <nav>
      <Link href="/experiments">Experiments</Link>
      <Link href="/daily-input">Daily input</Link>
      <Link href="/">Analyzer</Link>
      <Link href="/dashboard">Dashboard</Link>
      <Link href="/settings">Thresholds</Link>
      <Link href="/admin/users">Users</Link>
    </nav>
  );
}
