import { AccountHeader } from "@/components/account-header";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth-server";
import { deletionSchemas } from "@/lib/account-deletion";
import { ColorModePicker } from "@/components/account-color-mode";
import { DeleteAccountForm } from "./delete-account-form";

export const metadata = { title: "Account settings | OpenOak" };

export default async function SettingsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const enabled = Boolean(deletionSchemas(process.env.ACCOUNT_DELETION_SCHEMAS));
  return (
    <div className="min-h-dvh">
      <AccountHeader current="/settings" />
      <main className="mx-auto max-w-2xl px-5 pb-10">
        <h1 className="mt-8 text-3xl font-semibold">Account settings</h1>
        <p className="mt-3 break-words">{session.user.email}</p>
        <section className="app-panel-solid mt-10 p-5" aria-labelledby="appearance-title">
          <h2 id="appearance-title" className="mb-3 text-xl font-semibold">Appearance</h2>
          <ColorModePicker />
        </section>
        <section className="mt-6 rounded-2xl border border-destructive/40 p-5" aria-labelledby="delete-account-title">
          <h2 id="delete-account-title" className="text-xl font-semibold">Delete account and data</h2>
          <p className="mt-3">This permanently deletes your account, notes, owned boards and lists, tasks you created, deleted items, settings and memberships. Other people will lose access to content you own. AI connections and all sessions will end.</p>
          <p className="mt-3">This cannot be undone. Export any data you want to keep first. Copies already held by other people or AI services are outside OpenOak. Protected backups expire under the service’s retention policy.</p>
          {enabled ? <DeleteAccountForm email={session.user.email} /> : <p className="mt-5">For this installation, request deletion at <a href="mailto:openoaksoftware@proton.me" className="underline">openoaksoftware@proton.me</a>.</p>}
        </section>
      </main>
    </div>
  );
}
