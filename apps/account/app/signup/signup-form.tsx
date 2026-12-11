"use client";

import { authCopy } from "@openoak/shared/copy";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { authClient, signUp } from "@/lib/auth-client";
import { completionPath } from "@/lib/auth-paths";
import {
  AuthCard,
  AuthField,
  AuthFooter,
  AuthLink,
  AuthLoadingPage,
  AuthMessage,
  AuthPageShell,
  AuthSubmitButton,
} from "@/components/auth-components";
import { passwordPolicyError } from "@/lib/password-policy";


function SignupFormInner() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");
  const [hp, setHp] = useState("");

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (hp) return;
    setError("");

    const passwordError = passwordPolicyError(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setLoading(true);
    const { error } = await signUp.email({
      email,
      password,
      name: name.trim() || "User",
      callbackURL: completionPath(redirectTo),
    });

    if (error) {
      setError(error.message ?? "Account creation failed. Please try again.");
      setLoading(false);
      return;
    }

    setSent(true);
  }

  async function handleResend() {
    setResendLoading(true);
    setResendMessage("");
    setResendError("");

    try {
      const { error } = await authClient.sendVerificationEmail({
        email,
        callbackURL: completionPath(redirectTo),
      });

      if (error) {
        setResendError(error.message ?? "We could not resend the verification email. Please try again.");
      } else {
        setResendMessage("If this account is unverified, a new verification link has been sent.");
      }
    } catch {
      setResendError("We could not resend the verification email. Please try again.");
    } finally {
      setResendLoading(false);
    }
  }

  const loginHref = redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : "/login";

  return (
    <AuthPageShell
      footer={
        <AuthFooter>
          {authCopy.haveAccount} <AuthLink href={loginHref}>{authCopy.signIn}</AuthLink>
        </AuthFooter>
      }
    >
      <AuthCard>
        {sent ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <h1 className="text-2xl font-semibold">Verify your email</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Check <span className="font-medium text-foreground">{email}</span> for a verification link.
            </p>
            {resendError && <AuthMessage className="w-full">{resendError}</AuthMessage>}
            {resendMessage && <AuthMessage tone="info" className="w-full">{resendMessage}</AuthMessage>}
            <AuthSubmitButton
              type="button"
              loading={resendLoading}
              loadingLabel="Sending verification email…"
              onClick={handleResend}
            >
              Resend verification email
            </AuthSubmitButton>
          </div>
        ) : (
          <>
            <h1 className="mb-6 text-2xl font-semibold">{authCopy.createAccount}</h1>
            {error && <AuthMessage className="mb-4">{error}</AuthMessage>}
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="absolute size-0 overflow-hidden opacity-0" aria-hidden="true">
                <label htmlFor="website">Website</label>
                <input id="website" value={hp} onChange={(event) => setHp(event.target.value)} tabIndex={-1} autoComplete="off" />
              </div>
              <fieldset disabled={loading} className="contents">
                <AuthField id="name" label="Name" type="text" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" />
                <AuthField id="email" label="Email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                <AuthField id="password" label="Password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Letters and numbers, 8+ chars" />
              </fieldset>
              <AuthSubmitButton loading={loading} loadingLabel="Creating account…">
                {authCopy.createAccount}
              </AuthSubmitButton>
            </form>
          </>
        )}
      </AuthCard>
    </AuthPageShell>
  );
}

export function SignupForm() {
  return (
    <Suspense fallback={<AuthLoadingPage />}>
      <SignupFormInner />
    </Suspense>
  );
}
