"use client";

import { useState } from "react";
import { notify } from "@openoak/shared/chrome/toaster";
import { Button } from "@openoak/shared/ui/button";
import { MAX_MARKDOWN_FILES, MAX_MARKDOWN_REQUEST_BYTES } from "@/lib/markdown-import-limits";
import { MAX_NOTE_BODY_LENGTH } from "@/lib/note-validation";
import type { FolderItem } from "@/lib/types";

type Preview = { title: string; bytes: number; checklistItems: number; duplicate: boolean; warnings: string[] };
type Upload = { name: string; content: string };

export function MarkdownImportPanel({ folders, selectedFolderId, onImport }: {
  folders: FolderItem[];
  selectedFolderId: string | null;
  onImport: () => void;
}) {
  const [folderId, setFolderId] = useState(selectedFolderId ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<{ files: Upload[]; rows: Preview[]; operationId: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setPreview(undefined);
    setError("");
  }

  async function submit(mode: "preview" | "import" | "copy") {
    setError("");
    if (files.length > MAX_MARKDOWN_FILES || files.some((file) => !/\.md$/i.test(file.name))) {
      setError("Select up to 20 Markdown (.md) files.");
      return;
    }
    if (files.reduce((bytes, file) => bytes + file.size, 0) > MAX_MARKDOWN_REQUEST_BYTES) {
      setError("The import request is too large. Select fewer or smaller files.");
      return;
    }
    setBusy(true);
    try {
      const uploads = preview?.files ?? await Promise.all(files.map(async (file) => ({
        name: file.name,
        content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()),
      })));
      const response = await fetch("/api/import/markdown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, folderId: folderId || null, files: uploads, operationId: preview?.operationId }),
      });
      const result = await response.json();
      if (!response.ok) {
        notify.error(result.error || "Could not import notes. Try again.");
      } else if (mode === "preview") {
        setPreview({ files: uploads, rows: result.files, operationId: result.operationId });
      } else {
        setPreview(undefined);
        notify.success(`Imported ${result.imported} ${result.imported === 1 ? "note" : "notes"}. Skipped ${result.skipped} ${result.skipped === 1 ? "duplicate" : "duplicates"}.`);
        onImport();
      }
    } catch (error) {
      notify.error(error instanceof TypeError && mode === "preview"
        ? "Could not read the files or connect. Use UTF-8 Markdown files and try again."
        : "Could not import notes. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const duplicates = preview?.rows.some((row) => row.duplicate);
  return (
    <div className="space-y-4 text-sm">
      <label className="block space-y-1">
        <span className="block font-medium">Destination folder</span>
        <select className="w-full rounded-md border bg-background p-2" value={folderId} disabled={busy} onChange={(event) => {
          setFolderId(event.target.value);
          reset();
        }}>
          <option value="">Unsorted notes</option>
          {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="block font-medium">Markdown files</span>
        <input className="w-full rounded-md border bg-background p-2" type="file" accept=".md" multiple disabled={busy} onChange={(event) => {
          setFiles(Array.from(event.target.files ?? []));
          reset();
        }} />
      </label>
      <p className="text-muted-foreground">Up to {MAX_MARKDOWN_FILES} files. Each converted note body can contain up to {MAX_NOTE_BODY_LENGTH.toLocaleString("en-US")} characters.</p>
      {preview && (
        <ul aria-label="Import preview" className="divide-y rounded-md border">
          {preview.rows.map((row, index) => (
            <li key={index} className="break-words p-3">
              <p className="font-medium">{row.title}</p>
              <p className="text-muted-foreground">{row.checklistItems} checklist items · {row.bytes.toLocaleString()} bytes{row.duplicate && " · Duplicate"}</p>
              {row.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {row.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {!preview ? (
          <Button type="button" size="form" disabled={busy || files.length === 0} onClick={() => void submit("preview")}>Preview files</Button>
        ) : (
          <>
            {preview.rows.some((row) => !row.duplicate) && (
              <Button type="button" size="form" disabled={busy} onClick={() => void submit("import")}>{duplicates ? "Import new notes" : "Import notes"}</Button>
            )}
            {duplicates && (
              <Button type="button" size="form" variant="outline" disabled={busy} onClick={() => void submit("copy")}>
                {preview.rows.length === 1 ? "Import as copy" : "Import all as copies"}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
