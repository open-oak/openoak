"use client";

import { notify } from "@openoak/shared/chrome/toaster";
import { Button } from "@openoak/shared/ui/button";
import { formatNoteMarkdown } from "@/lib/note-portability";

export function SaveConflictBanner({ title, body, loadError, onLoad, onKeep }: {
  title: string;
  body: string;
  loadError: string | null;
  onLoad: () => void;
  onKeep: () => void;
}) {
  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(formatNoteMarkdown(title, body));
      notify.success("Draft copied.");
    } catch {
      notify.error("Could not copy draft.");
    }
  }

  return (
    <div className="shrink-0 border-b border-border bg-muted px-4 py-2 text-sm md:px-5">
      <p role="alert">This note changed in another window.</p>
      {loadError && <p role="status">{loadError}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="form" onClick={onLoad}>Load latest</Button>
        <Button type="button" variant="outline" size="form" onClick={onKeep}>Keep my version</Button>
        <Button type="button" variant="outline" size="form" onClick={copyDraft}>Copy my text</Button>
      </div>
    </div>
  );
}
