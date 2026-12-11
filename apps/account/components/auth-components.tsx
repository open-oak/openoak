import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { AuthCard } from "@openoak/shared/chrome/auth/primitives";
import { Logo } from "@/components/logo";

export { AuthCard, AuthField, AuthMessage, AuthSubmitButton } from "@openoak/shared/chrome/auth/primitives";

export function AuthPageShell({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center bg-background px-4 py-8 text-foreground sm:px-8">
      <div className="mx-auto grid w-full max-w-5xl items-center gap-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-12">
        <AuthCard className="hidden bg-muted lg:block lg:p-8">
          <Logo className="text-4xl" />
          <p className="mt-5 max-w-sm text-3xl font-semibold leading-tight">
            One account for every OpenOak app
          </p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Sign in once for OpenTodo, OpenOutline, and OpenKanban.
          </p>
        </AuthCard>

        <div className="mx-auto w-full max-w-sm lg:max-w-none">
          <Logo className="mb-5 text-2xl lg:hidden" />
          {children}
          <footer className="mt-5 space-y-3 text-center text-sm text-muted-foreground">
            {footer}
            <AuthLink href="https://openoak.org/legal/">Terms &amp; privacy</AuthLink>
          </footer>
        </div>
      </div>
    </main>
  );
}

export function AuthFooter({ children }: { children: React.ReactNode }) {
  return <p>{children}</p>;
}

export function AuthLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

export function AuthLoadingCard({ label = "Loading…" }: { label?: string }) {
  return (
    <AuthCard className="flex min-h-40 flex-col items-center justify-center gap-3">
      <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
      <p role="status" className="text-sm text-muted-foreground">{label}</p>
    </AuthCard>
  );
}

export function AuthLoadingPage() {
  return (
    <AuthPageShell>
      <AuthLoadingCard />
    </AuthPageShell>
  );
}
