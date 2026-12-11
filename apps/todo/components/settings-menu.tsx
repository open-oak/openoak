"use client";

import { Bell, Keyboard } from "lucide-react";
import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { notify } from "@openoak/shared/chrome/toaster";
import { RecoveryPanel } from "@openoak/shared/chrome/recovery-panel";
import { SettingsDialog } from "@openoak/shared/chrome/settings-dialog";
import {
  AboutSection, AccountSection, DataSection, SettingsRow, SettingsSection, SoftwareLicenses,
} from "@openoak/shared/chrome/settings-sections";
import { Switch } from "@openoak/shared/ui/switch";
import { loadDeletedTasks, restoreDeletedTask, purgeDeletedTask, setSmartListVisibility } from "@/app/actions";
import { ImportPanel } from "@/components/import-panel";
import { NotificationsPanel } from "@/components/notifications-panel";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSession, signOut } from "@/lib/auth-client";
import { downloadTodoExport } from "@/lib/download-export";
import { useAppStore } from "@/store/app-store";

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
const mod = isMac ? "⌘" : "Ctrl";

const LICENSES = [
  { name: "Next.js", version: "16.1.6", license: "MIT", author: "Vercel, Inc." },
  { name: "React", version: "19.2.3", license: "MIT", author: "Meta Platforms, Inc." },
  { name: "Tailwind CSS", version: "4.x", license: "MIT", author: "Tailwind Labs, Inc." },
  { name: "Prisma", version: "7.5.0", license: "Apache 2.0", author: "Prisma Data, Inc." },
  { name: "Better Auth", version: "1.5.4", license: "MIT", author: "Better Auth" },
  { name: "Zustand", version: "5.0.11", license: "MIT", author: "Poimandres" },
  { name: "Radix UI", version: "1.4.3", license: "MIT", author: "WorkOS" },
  { name: "shadcn/ui", version: "3.x", license: "MIT", author: "shadcn" },
  { name: "lucide-react", version: "0.577.0", license: "ISC", author: "Lucide Contributors" },
  { name: "class-variance-authority", version: "0.7.x", license: "Apache 2.0", author: "Joe Bell" },
  { name: "clsx", version: "2.x", license: "MIT", author: "Luke Edwards" },
  { name: "tailwind-merge", version: "3.5.0", license: "MIT", author: "Dany Castillo" },
  { name: "sonner", version: "2.x", license: "MIT", author: "Emil Kowalski" },
  { name: "date-fns", version: "4.x", license: "MIT", author: "date-fns contributors" },
  { name: "react-day-picker", version: "9.x", license: "MIT", author: "Giampaolo Bellavite" },
  { name: "cmdk", version: "1.x", license: "MIT", author: "Paco Coursey" },
  { name: "dnd kit", version: "6.x", license: "MIT", author: "Claudéric Demers" },
  { name: "Base UI", version: "1.x", license: "MIT", author: "MUI SAS" },
  { name: "next-themes", version: "0.4.x", license: "MIT", author: "Paco Coursey" },
  { name: "tw-animate-css", version: "1.x", license: "MIT", author: "jamiebuilds" },
];

const titles = {
  main: "Settings",
  licenses: "Software licenses",
  trash: "Deleted tasks",
  import: "Import tasks",
  notifications: "Notifications",
};

type View = keyof typeof titles;

function MainPanel({ isMobile, accountUrl, onView, onClose }: {
  isMobile: boolean;
  accountUrl?: string;
  onView: (view: View) => void;
  onClose: () => void;
}) {
  const soundId = useId();
  const allTasksId = useId();
  const completedTasksId = useId();
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const setSoundEnabled = useAppStore((s) => s.setSoundEnabled);
  const { data: session } = useSession();
  const [isExporting, setIsExporting] = useState(false);

  const handleSignOut = () => {
    onClose();
    const accountUrl = process.env.NEXT_PUBLIC_ACCOUNT_URL?.trim();
    signOut({ fetchOptions: { onSuccess: () => { window.location.href = accountUrl ? `${accountUrl}/login` : "/login"; } } });
  };

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);

    try {
      await downloadTodoExport("/api/export", "opentodo-export.json");
      notify.success("OpenTodo data exported.");
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Could not export your OpenTodo data.");
    } finally {
      setIsExporting(false);
    }
  };

  const userSettings = useAppStore((state) => state.userSettings);
  const router = useRouter();
  const [savingSmartList, startSmartListUpdate] = useTransition();
  const updateSmartList = (list: "all" | "completed", visible: boolean) => {
    startSmartListUpdate(async () => {
      try {
        const result = await setSmartListVisibility(list, visible);
        if (result?.error) { notify.error(result.error); return; }
        router.refresh();
      } catch {
        notify.error("Couldn’t update smart list settings.");
      }
    });
  };

  return (
    <>
      <SettingsSection title="Tasks">
        <SettingsRow
          label="Completion sound"
          sublabel="Play a sound when a task is completed"
          htmlFor={soundId}
          trailing={<Switch id={soundId} checked={soundEnabled} onCheckedChange={setSoundEnabled} />}
        />
        <SettingsRow icon={<Bell className="size-4" />} label="Notifications" onClick={() => onView("notifications")} />
      </SettingsSection>

      <SettingsSection title="Smart lists">
        <SettingsRow
          label="Show All"
          htmlFor={allTasksId}
          trailing={<input id={allTasksId} type="checkbox" disabled={savingSmartList || !userSettings} checked={userSettings?.showAllTasks ?? false} onChange={(event) => updateSmartList("all", event.target.checked)} />}
        />
        <SettingsRow
          label="Show Completed"
          htmlFor={completedTasksId}
          trailing={<input id={completedTasksId} type="checkbox" disabled={savingSmartList || !userSettings} checked={userSettings?.showCompletedTasks ?? false} onChange={(event) => updateSmartList("completed", event.target.checked)} />}
        />
      </SettingsSection>

      <DataSection
        recovery={{ label: "Deleted tasks", sublabel: "Restore tasks and their steps", onClick: () => onView("trash") }}
        importAction={{ label: "Import tasks", sublabel: "From Microsoft To Do or pasted text", onClick: () => onView("import") }}
        exportAction={{ label: isExporting ? "Exporting…" : "Export data", onClick: handleExport, disabled: isExporting }}
      />

      {!isMobile && (
        <SettingsSection title="Keyboard">
          <SettingsRow
            label="Keyboard shortcuts"
            sublabel={`${mod} + /`}
            onClick={() => window.dispatchEvent(new Event("show-shortcuts"))}
            trailing={<Keyboard className="size-4" aria-hidden="true" />}
          />
        </SettingsSection>
      )}

      <AccountSection name={session?.user?.name} email={session?.user?.email} accountUrl={accountUrl} onSignOut={handleSignOut} />
      <AboutSection
        version={process.env.NEXT_PUBLIC_APP_VERSION}
        revision={process.env.NEXT_PUBLIC_BUILD_REVISION}
        legalUrl={process.env.NEXT_PUBLIC_LEGAL_URL?.trim()}
        onShowLicenses={() => onView("licenses")}
      />
    </>
  );
}

export default function SettingsMenu({ accountUrl }: { accountUrl?: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("main");
  const router = useRouter();
  const isMobile = useIsMobile();

  useEffect(() => {
    const handler = () => { setView("main"); setOpen(true); };
    window.addEventListener("open-settings", handler);
    return () => window.removeEventListener("open-settings", handler);
  }, []);

  // Deep link from the website: /?import=microsoft-to-do opens the importer.
  useEffect(() => {
    if (!new URL(window.location.href).searchParams.has("import")) return;
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      url.searchParams.delete("import");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      setView("import");
      setOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function close() {
    setOpen(false);
    setView("main");
  }

  return (
    <SettingsDialog
      open={open}
      onClose={close}
      title={titles[view]}
      description={view === "licenses" ? "Open source acknowledgements" : undefined}
      onBack={view === "main" ? undefined : () => setView("main")}
      returnFocus={() => document.querySelector<HTMLElement>('[data-sidebar="trigger"]')?.focus()}
      // Keep the mobile import actions above the PWA install notice.
      className={view === "import" ? "todo-mobile-viewport-overlay max-md:z-[110]" : "todo-mobile-viewport-overlay"}
      bodyClassName={view === "notifications" ? "p-0" : undefined}
    >
      {view === "main" && <MainPanel isMobile={isMobile} accountUrl={accountUrl} onView={setView} onClose={close} />}
      {view === "licenses" && <SoftwareLicenses licenses={LICENSES} />}
      {view === "notifications" && <NotificationsPanel />}
      {view === "import" && <ImportPanel />}
      {view === "trash" && <RecoveryPanel load={loadDeletedTasks} restore={restoreDeletedTask} purge={purgeDeletedTask} onRestore={() => router.refresh()} />}
    </SettingsDialog>
  );
}
