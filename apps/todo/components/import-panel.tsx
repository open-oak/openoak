"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@openoak/shared/lib/utils";
import { MAX_IMPORT_BYTES } from "@/lib/todo-validation";
import { getDeviceTimeZone } from "@/lib/todo-day";
import type { ImportSummary } from "@/lib/todo-import-server";
import { TODO_SYNC_NOW_EVENT } from "@/components/collaboration-sync";

export const IMPORT_GUIDE_URL = "https://www.opentodo.org/microsoft-to-do-alternative";

const button = "min-h-10 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50 hover:bg-accent/40";
const field = "w-full rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

type ImportPayload = { kind: "opentodo"; file: File } | (
  | { kind: "file"; filename: string; content: string }
  | { kind: "text"; content: string; listName: string }
) & { timeZone: string };

function ImportCounts({ summary, preview }: { summary: ImportSummary; preview: boolean }) {
  const hasReminderNotes = summary.lists.some((list) => list.remindersKeptAsNote > 0);
  return (
    <section aria-label={preview ? "Import preview" : "Import receipt"} className="space-y-3">
      <h3 className="text-sm font-semibold">{preview ? "Import preview" : "Import receipt"}</h3>
      <p role="status" className="text-sm text-muted-foreground">
        {preview ? "Tasks to import" : "Tasks imported"} <strong>{summary.tasksImported.toLocaleString()}</strong>
        {summary.tasksSkipped > 0 && ` · Duplicates skipped ${summary.tasksSkipped.toLocaleString()}`}
      </p>
      {summary.nativeRestore && (
        <p className="text-sm text-muted-foreground">
          {preview ? "You will own the restored lists. Invite collaborators again after restoring." : "You own the restored lists. Invite collaborators again to share them."}
        </p>
      )}
      <ul className="grid gap-2">
        {summary.lists.map((list, index) => (
          <li key={index} className="rounded-lg border border-border/60 p-3">
            <h4 className="break-words text-sm font-medium">{list.name}{list.isDefault && " (default list)"}</h4>
            {list.flaggedEmail ? (
              <p className="mt-1 text-sm text-muted-foreground">
                Flagged email tasks skipped <strong>{list.flaggedEmailTasksSkipped.toLocaleString()}</strong>
              </p>
            ) : (
              <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
                {([
                  ["Tasks", list.tasks],
                  ["Steps", list.steps],
                  ["Completed tasks", list.completed],
                  ["With a due date", list.withDueDate],
                  ["Repeats mapped", list.repeatsMapped],
                  ["Repeats kept in notes", list.repeatsKeptAsNote],
                  ["Reminders kept in notes", list.remindersKeptAsNote],
                  ["Duplicates skipped", list.duplicatesSkipped],
                  ["Tasks with skipped attachments", list.attachmentsSkipped],
                ] as const).map(([label, count]) => (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-right tabular-nums">{count.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
      {hasReminderNotes && (
        <p className="text-sm text-muted-foreground">
          {preview ? "OpenTodo will keep reminders in task notes only." : "OpenTodo kept reminders in task notes only."}
        </p>
      )}
    </section>
  );
}

export function ImportPanel() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"file" | "opentodo" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [listName, setListName] = useState("Imported tasks");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<ImportSummary | null>(null);
  const [pending, setPending] = useState<{ payload: ImportPayload; summary: ImportSummary } | null>(null);

  async function makePayload(): Promise<ImportPayload> {
    const timeZone = getDeviceTimeZone();
    if (mode !== "text") {
      if (!file) throw new Error("Choose a file first.");
      if (file.size > MAX_IMPORT_BYTES) throw new Error("The file is too large. The limit is 4 MB.");
      if (mode === "opentodo") return { kind: "opentodo", file };
      return { kind: "file", filename: file.name, content: await file.text(), timeZone };
    }
    if (!text.trim()) throw new Error("Paste at least one task.");
    if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error("The text is too long. The limit is 4 MB.");
    return { kind: "text", content: text, listName, timeZone };
  }

  async function runImport() {
    setError("");
    setReceipt(null);
    setBusy(true);
    try {
      const payload = pending?.payload ?? await makePayload();
      const endpoint = payload.kind === "opentodo" ? `/api/import?format=opentodo&preview=${!pending}` : "/api/import";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload.kind === "opentodo" ? payload.file : JSON.stringify({ ...payload, preview: !pending }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => null) as { summary?: ImportSummary; error?: string } | null;
      if (!response.ok || !result?.summary) {
        setError(result?.error || "The import did not work. Check your connection and try again.");
        return;
      }
      if (!pending) {
        setPending({ payload, summary: result.summary });
        return;
      }
      setReceipt(result.summary);
      setPending(null);
      setFile(null);
      setText("");
      if (fileInput.current) fileInput.current.value = "";
      router.refresh();
      window.dispatchEvent(new Event(TODO_SYNC_NOW_EVENT));
    } catch (error) {
      setError(error instanceof Error ? error.message : "The import did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div aria-busy={busy} className="text-foreground">
      {pending && <ImportCounts summary={pending.summary} preview />}
      <fieldset disabled={busy || Boolean(pending)} hidden={Boolean(pending)}>
        <div role="tablist" aria-label="Import source" className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-border/50 bg-muted/20 p-1">
          {([["file", "Microsoft To Do file"], ["opentodo", "OpenTodo file"], ["text", "Paste text"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => { setMode(value); setFile(null); if (fileInput.current) fileInput.current.value = ""; setError(""); setReceipt(null); }}
              className={cn(
                "min-h-9 rounded-lg px-3 text-sm font-medium transition-colors",
                mode === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {mode !== "text" ? (
          <div className="space-y-3">
            <p className="text-sm">
              {mode === "opentodo"
                ? "Choose an OpenTodo JSON export to restore your lists and tasks."
                : "Choose a JSON or CSV file from Microsoft To Do Export. OpenTodo skips tasks you already have."}
            </p>
            {mode === "file" && (
              <a href={IMPORT_GUIDE_URL} target="_blank" rel="noopener" className="inline-block text-sm font-medium underline underline-offset-4">
                How to get the file
              </a>
            )}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Export file</span>
              <input
                ref={fileInput}
                type="file"
                accept={mode === "opentodo" ? ".json,application/json" : ".json,.csv,application/json,text/csv"}
                onChange={(event) => { setFile(event.target.files?.[0] ?? null); setReceipt(null); }}
                className="block w-full text-sm file:mr-3 file:min-h-9 file:rounded-lg file:border file:border-border/60 file:bg-background file:px-3 file:text-sm file:font-medium file:text-foreground"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">
              Copy tasks from Microsoft To Do (or the text of a printed list) and paste them here. One task per line. Indented lines become steps. A line that starts with # starts a new list.
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">List name</span>
              <input value={listName} onChange={(event) => setListName(event.target.value)} maxLength={255} className={field} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Tasks</span>
              <textarea
                value={text}
                onChange={(event) => { setText(event.target.value); setReceipt(null); }}
                rows={8}
                placeholder={"Buy groceries\n  Milk\n  Bread\nCall the dentist\n\n# Work\nSend the report"}
                className={cn(field, "font-mono text-[13px] leading-relaxed")}
              />
            </label>
          </div>
        )}
      </fieldset>
      {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
      {receipt && <div className="mt-4"><ImportCounts summary={receipt} preview={false} /></div>}

      <div className="mt-4 flex flex-wrap gap-2">
        {pending && (
          <button type="button" className={button} disabled={busy} onClick={() => {
            setPending(null);
            setError("");
          }}>Edit import</button>
        )}
        <button type="button" className={cn(button, "bg-foreground text-background hover:bg-foreground/90")} disabled={busy} onClick={() => void runImport()}>
          {pending ? (busy ? "Importing…" : "Confirm import") : (busy ? "Preparing preview…" : "Preview import")}
        </button>
      </div>
    </div>
  );
}
