"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@openoak/shared/ui/button";
import { AuthCard, AuthLoadingCard, AuthMessage, AuthPageShell } from "@/components/auth-components";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const verificationError = searchParams.get("error");
  const redirectTo = searchParams.get("redirect");
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    async function verify() {
      if (verificationError) {
        setStatus("error");
        setError(
          verificationError === "TOKEN_EXPIRED"
            ? "This verification link has expired. Sign in to request a new one."
            : "This verification link is invalid or has already been used.",
        );
        return;
      }

      if (!token) {
        setStatus("error");
        setError("Missing verification token.");
        return;
      }

      const { error } = await authClient.verifyEmail({ query: { token } });

      if (error) {
        setStatus("error");
        setError(error.message ?? "The link may have expired or is invalid.");
        return;
      }

      setStatus("success");
    }

    verify();
  }, [token, verificationError]);

  const loginHref = redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : "/login";

  if (status === "loading") return <AuthLoadingCard label="Verifying email…" />;

  const verified = status === "success";

  return (
    <AuthCard className="space-y-4 text-center">
      {verified
        ? <CheckCircle2 className="mx-auto size-10 text-primary" aria-hidden />
        : <XCircle className="mx-auto size-10 text-destructive" aria-hidden />}
      <h1 className="text-2xl font-semibold">{verified ? "Verification successful" : "Verification failed"}</h1>
      <AuthMessage tone={verified ? "info" : "error"}>
        {verified ? "Your OpenOak account is ready to use." : error}
      </AuthMessage>
      <Button size="form" className="w-full" asChild>
        <Link href={loginHref}>Sign in</Link>
      </Button>
    </AuthCard>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthPageShell>
      <Suspense fallback={<AuthLoadingCard label="Verifying email…" />}>
        <VerifyEmailContent />
      </Suspense>
    </AuthPageShell>
  );
}
