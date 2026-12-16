"use client";

import { useState } from "react";
import { Keyboard, Palette } from "lucide-react";
import { SettingsDialog } from "@openoak/shared/chrome/settings-dialog";
import { AboutSection, AccountSection, DataSection, SettingsRow, SettingsSection, SoftwareLicenses } from "@openoak/shared/chrome/settings-sections";
import { RecoveryPanel } from "@openoak/shared/chrome/recovery-panel";
import { notify } from "@openoak/shared/chrome/toaster";
import { AppearancePickerBody } from "../../../../shared/appearance/picker-body";
import { toStoredWallpaper, toWallpaperChoice } from "@/lib/appearance-options";
import { authClient } from "@/lib/auth-client";
import type { FolderItem, NotesSettings } from "@/lib/types";
import { BackupRestorePanel } from "./backup-restore-panel";
import { MarkdownImportPanel } from "./markdown-import-panel";
import { LICENSES } from "./constants";
import { KEYBOARD_SHORTCUTS } from "./header-actions-menu";
import { loadDeletedNotes, restoreDeletedNote, purgeDeletedNote } from "@/app/actions";

const titles = {
  main: "Settings",
  appearance: "Appearance",
  shortcuts: "Keyboard shortcuts",
  licenses: "Software licenses",
  trash: "Deleted notes",
  import: "Import Markdown",
  backup: "Restore from backup",
};

export function SettingsMenu({ name, email, accountUrl, folders, selectedFolderId, onClose, onRestore, returnFocus, settings, onPatch, onBackupRestore }: {
  name: string | null;
  email: string | null;
  accountUrl: string;
  folders: FolderItem[];
  selectedFolderId: string | null;
  onClose: () => void;
  onRestore: () => void;
  returnFocus: () => void;
  onBackupRestore: (settings: NotesSettings) => void;
  settings: NotesSettings;
  onPatch: (patch: Partial<NotesSettings>) => void;
}) {
  const [view, setView] = useState<keyof typeof titles>("main");
  const [exporting, setExporting] = useState(false);
  async function exportNotes() {
    setExporting(true);
    try {
      const response = await fetch("/api/export", { cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Export failed");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `openoutline-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify.success("OpenOutline data exported.");
    } catch {
      notify.error("Could not export notes. Check your connection and try again.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <SettingsDialog
      open
      onClose={onClose}
      onBack={view === "main" ? undefined : () => setView("main")}
      title={titles[view]}
      description={view === "licenses" ? "Open source acknowledgements" : undefined}
      className="notes-mobile-dialog"
      returnFocus={returnFocus}
    >
      {view === "appearance" ? (
        <div className="px-1 pb-2">
          <AppearancePickerBody
            theme={settings.accentColor}
            mode={settings.colorMode}
            wallpaper={toWallpaperChoice(settings.wallpaper)}
            wallpaperBlur={settings.wallpaperBlur}
            glass={settings.glassEnabled}
            onThemeChange={(accentColor) => onPatch({ accentColor })}
            onModeChange={(colorMode) => onPatch({ colorMode })}
            onWallpaperChange={(choice) => onPatch({ wallpaper: toStoredWallpaper(choice) })}
            onWallpaperBlurChange={(wallpaperBlur) => onPatch({ wallpaperBlur })}
            onGlassChange={(glassEnabled) => onPatch({ glassEnabled })}
          />
        </div>
      ) : view === "shortcuts" ? (
        <SettingsSection title="Shortcuts">
          <dl>
            {KEYBOARD_SHORTCUTS.map(([label, keys]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm">
                <dt>{label}</dt>
                <dd className="text-right text-muted-foreground">{keys}</dd>
              </div>
            ))}
          </dl>
        </SettingsSection>
      ) : view === "licenses" ? (
        <SoftwareLicenses licenses={LICENSES} />
      ) : view === "import" ? (
        <MarkdownImportPanel folders={folders} selectedFolderId={selectedFolderId} onImport={onRestore} />
      ) : view === "backup" ? (
        <BackupRestorePanel onRestore={onBackupRestore} />
      ) : view === "trash" ? (
        <RecoveryPanel load={loadDeletedNotes} restore={restoreDeletedNote} purge={purgeDeletedNote} onRestore={onRestore} />
      ) : (
        <>
          <SettingsSection title="General">
            <SettingsRow icon={<Palette className="size-4" />} label={titles.appearance} sublabel="Color, theme and background" onClick={() => setView("appearance")} />
            <SettingsRow icon={<Keyboard className="size-4" />} label={titles.shortcuts} onClick={() => setView("shortcuts")} />
          </SettingsSection>
          <DataSection
            recovery={{ label: titles.trash, sublabel: "Restore deleted notes", onClick: () => setView("trash") }}
            importAction={{ label: titles.import, sublabel: "Create notes from Markdown files", onClick: () => setView("import") }}
            restoreAction={{ label: titles.backup, sublabel: "Restore notes from an OpenOutline JSON export", onClick: () => setView("backup") }}
            exportAction={{ label: exporting ? "Exporting…" : "Export data", onClick: () => void exportNotes(), disabled: exporting }}
          />
          <AccountSection name={name} email={email} accountUrl={accountUrl} onSignOut={async () => {
            await authClient.signOut();
            window.location.assign(accountUrl ? `${accountUrl}/login` : "/login");
          }} />
          <AboutSection
            version={process.env.NEXT_PUBLIC_APP_VERSION}
            revision={process.env.NEXT_PUBLIC_BUILD_REVISION}
            legalUrl={process.env.NEXT_PUBLIC_LEGAL_URL?.trim()}
            onShowLicenses={() => setView("licenses")}
          />
        </>
      )}
    </SettingsDialog>
  );
}
