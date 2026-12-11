"use client";

import { useId, useState } from "react";
import { SettingsDialog } from "@openoak/shared/chrome/settings-dialog";
import { AboutSection, AccountSection, DataSection, SettingsSection, SoftwareLicenses } from "@openoak/shared/chrome/settings-sections";
import { RecoveryPanel } from "@openoak/shared/chrome/recovery-panel";
import { notify } from "@openoak/shared/chrome/toaster";
import { Textarea } from "@openoak/shared/ui/textarea";
import { MAX_DAILY_NOTE_TEMPLATE_LENGTH } from "@/lib/daily-date";
import { Button } from "@openoak/shared/ui/button";
import { authClient } from "@/lib/auth-client";
import type { FolderItem, NotesSettings } from "@/lib/types";
import { BackupRestorePanel } from "./backup-restore-panel";
import { MarkdownImportPanel } from "./markdown-import-panel";
import { LICENSES } from "./constants";
import { loadDeletedNotes, restoreDeletedNote, purgeDeletedNote, updateSettings } from "@/app/actions";

const titles = {
  main: "Settings",
  licenses: "Software licenses",
  trash: "Deleted notes",
  import: "Import Markdown",
  backup: "Restore from backup",
};

export function SettingsMenu({ name, email, accountUrl, folders, selectedFolderId, onClose, onRestore, returnFocus, dailyNoteTemplate, onTemplateSaved, onBackupRestore }: {
  name: string | null;
  email: string | null;
  accountUrl: string;
  folders: FolderItem[];
  selectedFolderId: string | null;
  onClose: () => void;
  onRestore: () => void;
  returnFocus: () => void;
  onBackupRestore: (settings: NotesSettings) => void;
  dailyNoteTemplate: string;
  onTemplateSaved: (template: string) => void;
}) {
  const [view, setView] = useState<keyof typeof titles>("main");
  const templateId = useId();
  const [template, setTemplate] = useState(dailyNoteTemplate);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState("");
  async function saveTemplate() {
    setSavingTemplate(true);
    setTemplateError("");
    try {
      const result = await updateSettings({ dailyNoteTemplate: template });
      if (result.ok) onTemplateSaved(result.data.dailyNoteTemplate);
      else setTemplateError(result.error);
    } catch {
      setTemplateError("Could not save the daily note template. Try again.");
    } finally {
      setSavingTemplate(false);
    }
  }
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
      {view === "licenses" ? (
        <SoftwareLicenses licenses={LICENSES} />
      ) : view === "import" ? (
        <MarkdownImportPanel folders={folders} selectedFolderId={selectedFolderId} onImport={onRestore} />
      ) : view === "backup" ? (
        <BackupRestorePanel onRestore={onBackupRestore} />
      ) : view === "trash" ? (
        <RecoveryPanel load={loadDeletedNotes} restore={restoreDeletedNote} purge={purgeDeletedNote} onRestore={onRestore} />
      ) : (
        <>
          <SettingsSection title="Daily notes">
            <form className="space-y-2 px-4 py-3" onSubmit={(event) => {
              event.preventDefault();
              void saveTemplate();
            }}>
              <label htmlFor={templateId} className="text-sm font-medium">Daily note template</label>
              <Textarea id={templateId} rows={4} value={template} maxLength={MAX_DAILY_NOTE_TEMPLATE_LENGTH}
                onChange={(event) => setTemplate(event.target.value)} aria-describedby={`${templateId}-hint`} />
              <p id={`${templateId}-hint`} className="text-xs text-muted-foreground">Markdown for new daily notes.</p>
              {templateError && <p role="alert" className="text-sm text-destructive">{templateError}</p>}
              <Button type="submit" size="form" disabled={savingTemplate || template === dailyNoteTemplate}>
                {savingTemplate ? "Saving…" : "Save template"}
              </Button>
            </form>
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
