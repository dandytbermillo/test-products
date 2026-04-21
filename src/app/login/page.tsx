"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        // Intentionally generic. Server also returns a generic message
        // and never reveals username-exists vs wrong-password vs locked.
        setError("Invalid username or password.");
        return;
      }
      const body = (await res.json()) as {
        user: { mustChangePassword: boolean };
      };
      router.replace(body.user.mustChangePassword ? "/change-password" : "/daily-input");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card stack" style={{ maxWidth: "24rem", margin: "2rem auto" }}>
      <h1>Sign in</h1>
      <form onSubmit={onSubmit} className="stack">
        <label>
          <span className="label-row">Username</span>
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus
          />
        </label>
        <label>
          <span className="label-row">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && (
          <div className="inline-save-error" role="alert">
            {error}
          </div>
        )}
        <div className="toolbar">
          <button type="submit" className="primary" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </form>
    </section>
  );
}
