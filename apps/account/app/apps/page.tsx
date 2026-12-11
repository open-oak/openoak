import { suiteUrls } from "../../../../shared/suite-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth-server";
import { AccountHeader } from "@/components/account-header";
import { AppLauncher } from "./app-launcher";

export default async function AppsPage() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  const urls = suiteUrls();
  return (
    <div className="flex min-h-dvh flex-col">
      <AccountHeader current="/apps" />
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-12 sm:px-8">
        <h1 className="sr-only">My apps</h1>
        <AppLauncher apps={[
          { name: "OpenTodo", href: urls.todo, icon: "✅" },
          { name: "OpenOutline", href: urls.outline, icon: "📝" },
          { name: "OpenKanban", href: urls.kanban, icon: "📋" },
        ]} />
      </main>
    </div>
  );
}
