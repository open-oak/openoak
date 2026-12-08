"use client";

import { useState } from "react";
import { formatNoteMarkdown } from "@/lib/note-portability";

export function SaveConflictBanner({ title, body, loadError, onLoad, onKeep }: {
  title: string;
  body: string;
  loadError: string | null;
  onLoad: () => void;
  onKeep: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState("");

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(formatNoteMarkdown(title, body));
      setCopyStatus("Draft copied.");
    } catch {
      setCopyStatus("Could not copy draft.");
    }
  }

  return (
    <div className="shrink-0 border-b border-border bg-muted px-4 py-2 text-sm md:px-5">
      <p role="alert">This note changed in another window.</p>
      {loadError && <p role="status">{loadError}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button type="button" className="notes-secondary-button" onClick={onLoad}>Load latest</button>
        <button type="button" className="notes-secondary-button" onClick={onKeep}>Keep my version</button>
        <button type="button" className="notes-secondary-button" onClick={copyDraft}>Copy my text</button>
        <span role="status">{copyStatus}</span>
      </div>
    </div>
  );
}
