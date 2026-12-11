"use client";

import { useState } from "react";
import { notify } from "@openoak/shared/chrome/toaster";
import { Button } from "@openoak/shared/ui/button";
import { BACKUP_TOO_LARGE, MAX_BACKUP_BYTES, type BackupRestoreSummary } from "@/lib/backup-restore-types";
import type { NotesSettings } from "@/lib/types";

export function BackupRestorePanel({ onRestore }: { onRestore: (settings: NotesSettings) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ summary: BackupRestoreSummary; operationId: string } | null>(null);
  const [receipt, setReceipt] = useState<BackupRestoreSummary | null>(null);
  const [appearance, setAppearance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!file || busy) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setError(BACKUP_TOO_LARGE);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const mode = preview ? "confirm" : "preview";
      const response = await fetch(`/api/import/backup?mode=${mode}&appearance=${appearance}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(preview ? { "X-Restore-Operation": preview.operationId } : {}),
        },
        body: file,
      });
      if (response.status === 413 && !response.headers.get("content-type")?.includes("application/json")) {
        throw new Error("The server rejected this backup because it is too large.");
      }
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.summary) {
        throw new Error(result?.error || "The restore could not finish. Try again.");
      }
      if (preview) {
        setReceipt(result.summary);
        notify.success("OpenOutline backup restored.");
        setPreview(null);
        onRestore(result.settings);
      } else {
        setPreview(result);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "The restore could not finish. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <label className="block space-y-2 text-sm font-medium">
        <span>OpenOutline JSON backup</span>
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          className="block w-full rounded-md border p-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-foreground"
          onChange={(event) => {
            const selected = event.target.files?.[0] ?? null;
            setFile(selected);
            setPreview(null);
            setReceipt(null);
            setAppearance(false);
            setError(selected && selected.size > MAX_BACKUP_BYTES ? BACKUP_TOO_LARGE : "");
          }}
        />
      </label>
      {preview && <RestoreCounts summary={preview.summary} preview />}
      {preview && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={appearance} disabled={busy} onChange={(event) => setAppearance(event.target.checked)} />
          Also restore appearance
        </label>
      )}
      {receipt && <div role="status"><RestoreCounts summary={receipt} /></div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!receipt && (
        <Button type="button" size="form" disabled={!file || busy || file.size > MAX_BACKUP_BYTES} onClick={() => void submit()}>
          {preview ? (busy ? "Restoring…" : "Confirm restore") : (busy ? "Preparing preview…" : "Preview restore")}
        </Button>
      )}
    </div>
  );
}

function RestoreCounts({ summary, preview = false }: { summary: BackupRestoreSummary; preview?: boolean }) {
  return (
    <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label={preview ? "Restore preview" : "Restore complete"}>
      <h3 className="font-semibold">{preview ? "Restore preview" : "Restore complete"}</h3>
      <table className="w-full text-left">
        <thead className="text-muted-foreground">
          <tr><th scope="col">Items</th><th scope="col">{preview ? "To add" : "Added"}</th><th scope="col">Already present</th></tr>
        </thead>
        <tbody>
          {([["Folders", summary.folders], ["Notes", summary.notes], ["Trash", summary.trash]] as const).map(([label, counts]) => (
            <tr key={label} className="border-t">
              <th scope="row" className="py-1 font-medium">{label}</th>
              <td>{counts.added.toLocaleString()}</td>
              <td>{counts.existing.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground">Matching folders merge by name. Existing notes are kept.</p>
      {summary.missingFolders > 0 && (
        <p>{summary.missingFolders.toLocaleString()} {summary.missingFolders === 1 ? "item has" : "items have"} a folder missing from the backup.
          {preview ? " These items will be restored as unfiled." : " These items were restored as unfiled."}</p>
      )}
    </section>
  );
}
