"use client";

import { LocalAuthForm as SharedLocalAuthForm, type LocalAuthFormProps } from "@openoak/shared/chrome/auth/local-auth-form";
import { authClient } from "@/lib/auth-client";

export function LocalAuthForm(props: LocalAuthFormProps) {
  return <SharedLocalAuthForm {...props} signIn={authClient.signIn.email} signUp={authClient.signUp.email} />;
}
