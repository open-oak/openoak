"use client";

import { authCopy } from "../../copy";

import { type FormEvent, useState } from "react";
import { Button } from "../../ui/button";
import { AuthCard, AuthField, AuthMessage, AuthSubmitButton } from "./primitives";

type Credentials = { email: string; password: string };
type AuthResult = { error?: { message?: string } | null };

export type LocalAuthFormProps = { productName: string; redirectTo: string };

export function LocalAuthForm({
  productName,
  redirectTo,
  signIn,
  signUp,
}: LocalAuthFormProps & {
  signIn: (credentials: Credentials) => Promise<AuthResult>;
  signUp: (credentials: Credentials & { name: string }) => Promise<AuthResult>;
}) {
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = creating ? authCopy.createAccount : authCopy.signIn;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    const name = String(data.get("name") || "").trim();
    setPending(true);
    setError(null);

    try {
      const result = creating ? await signUp({ email, password, name: name || email }) : await signIn({ email, password });
      if (!result.error) {
        window.location.assign(redirectTo);
        return;
      }
      setError(result.error.message || "Authentication failed. Please try again.");
    } catch {
      setError("Authentication failed. Please try again.");
    }
    setPending(false);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <AuthCard className="max-w-sm">
        <p className="text-sm font-medium text-muted-foreground">{productName}</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
        {creating && <p className="mt-2 text-sm text-muted-foreground">Create a local account for this installation.</p>}

        <form className="mt-6 space-y-4" onSubmit={submit}>
          <fieldset className="space-y-4" disabled={pending}>
            {creating && <AuthField id="name" name="name" label="Name" autoComplete="name" />}
            <AuthField id="email" name="email" label="Email" type="email" autoComplete="email" required />
            <AuthField
              id="password"
              name="password"
              label="Password"
              type="password"
              minLength={8}
              autoComplete={creating ? "new-password" : "current-password"}
              required
            />
          </fieldset>
          {error && <AuthMessage>{error}</AuthMessage>}
          <AuthSubmitButton loading={pending} loadingLabel={creating ? "Creating account…" : "Signing in…"}>
            {title}
          </AuthSubmitButton>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
          <span>{creating ? authCopy.haveAccount : authCopy.needAccount}</span>
          <Button
            type="button"
            variant="link"
            size="form"
            className="px-1 text-foreground"
            disabled={pending}
            onClick={() => {
              setCreating(!creating);
              setError(null);
            }}
          >
            {creating ? authCopy.signIn : authCopy.createAccount}
          </Button>
        </div>
      </AuthCard>
    </main>
  );
}
