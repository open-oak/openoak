import Link from "next/link";
import { Button } from "@openoak/shared/ui/button";
import { suiteUrls } from "../../../shared/suite-config";
import { Logo } from "./logo";

const pages = [
  { href: "/apps", label: "My apps" },
  { href: "/settings", label: "Account settings" },
  { href: "/connected-ai", label: "AI connections" },
] as const;

export function AccountHeader({
  current,
  signInHref,
}: {
  current: (typeof pages)[number]["href"];
  signInHref?: string;
}) {
  return (
    <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-5 sm:px-8 sm:py-7">
      <a href={suiteUrls().home} aria-label="OpenOak home" className="rounded-sm">
        <Logo className="text-2xl" />
      </a>
      <nav aria-label="Account" className="flex flex-wrap items-center gap-1">
        {signInHref ? (
          <Button size="form" variant="outline" asChild>
            <Link href={signInHref}>Sign in</Link>
          </Button>
        ) : (
          <>
            {pages.map(({ href, label }) => (
              <Button key={href} size="form" variant={href === current ? "secondary" : "ghost"} asChild>
                <Link href={href} aria-current={href === current ? "page" : undefined}>{label}</Link>
              </Button>
            ))}
            <form action="/logout" method="post">
              <Button type="submit" size="form" variant="outline">Sign out</Button>
            </form>
          </>
        )}
      </nav>
    </header>
  );
}
