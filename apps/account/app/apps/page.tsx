import { suiteUrls } from "../../../../shared/suite-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth-server";
import { Logo } from "@/components/logo";
import { AppLauncher } from "./app-launcher";

export default async function AppsPage() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  const urls = suiteUrls();
  return (
    <main className="min-h-dvh px-5 py-5 sm:px-8 sm:py-7">
      <div className="mx-auto flex min-h-[calc(100dvh-2.5rem)] w-full max-w-6xl flex-col sm:min-h-[calc(100dvh-3.5rem)]">
        <header className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <a href={urls.home} aria-label="OpenOak home" className="rounded-sm">
            <Logo className="text-2xl" />
          </a>
          <div className="flex flex-wrap items-center gap-2">
            <a href="/settings" className="inline-flex min-h-10 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold hover:bg-accent">Account settings</a>
            <a href="/connected-ai" className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-accent motion-reduce:transition-none">
              AI connections
            </a>
            <form action="/logout" method="post">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-accent motion-reduce:transition-none"
              >
                Sign out
              </button>
            </form>
          </div>
        </header>

        <section className="flex flex-1 items-center justify-center py-12">
          <AppLauncher apps={[{ name: "OpenTodo", href: urls.todo, icon: "✅" }, { name: "OpenOutline", href: urls.outline, icon: "📝" }, { name: "OpenKanban", href: urls.kanban, icon: "📋" }]} />
        </section>
      </div>
    </main>
  );
}
