import { LockKey, SignIn } from "@phosphor-icons/react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { loginFn } from "../lib/server-api";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

const LoginPage = () => {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const pwd = (formData.get("password") as string)?.trim() || password.trim();
    if (!pwd) {
      setError("Enter admin password");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await loginFn(pwd);
      if (res.ok) {
        await router.invalidate();
        window.location.href = "/";
        return;
      }
      setError(res.error || "Incorrect password");
    } catch {
      setError("Failed to connect to server");
    }
    setLoading(false);
  };

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="h-full w-full overflow-y-auto overscroll-contain"
    >
      <div className="mx-auto grid min-h-full w-full max-w-6xl content-center items-center gap-8 px-4 py-8 sm:px-8 md:grid-cols-[1.1fr_0.9fr] md:gap-14 lg:px-12">
        <div className="max-w-xl">
          <p className="text-accent-foreground mb-3 text-sm font-semibold">
            Kynos operations
          </p>
          <h1 className="text-display font-semibold">
            Manage your WhatsApp bot
          </h1>
          <p className="text-muted-foreground mt-4 max-w-[46ch] text-base">
            Link an account, manage access, and inspect how the agent responds.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="console-panel space-y-5 p-5 sm:p-8"
          aria-labelledby="sign-in-heading"
        >
          <div className="space-y-2">
            <span className="rounded-control bg-accent text-accent-foreground flex size-10 items-center justify-center">
              <LockKey className="size-5" aria-hidden="true" />
            </span>
            <h2 id="sign-in-heading" className="text-xl font-semibold">
              Admin sign-in
            </h2>
            <p className="text-muted-foreground text-sm">
              Enter the password for this Kynos instance.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Admin password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              aria-describedby={error ? "sign-in-error" : undefined}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
            />
          </div>

          {error && (
            <div
              id="sign-in-error"
              role="alert"
              className="rounded-control bg-destructive/10 px-3 py-2 text-sm text-[var(--danger-ink)]"
            >
              {error}
            </div>
          )}

          <Button type="submit" disabled={loading} className="w-full">
            <SignIn className="h-4 w-4" />
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
};
