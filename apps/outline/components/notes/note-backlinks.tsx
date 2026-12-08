"use client";

import { useEffect, useState } from "react";
import { loadNoteBacklinks } from "@/app/actions";
import { noteHref } from "@/lib/note-link-url";
import type { NoteBacklink } from "@/lib/types";

export function NoteBacklinks({ noteId, refresh }: { noteId: string; refresh: number }) {
  const [result, setResult] = useState<{ links: NoteBacklink[]; error?: string }>();

  useEffect(() => {
    let cancelled = false;
    void loadNoteBacklinks(noteId).then((response) => {
      if (!cancelled) setResult(response.ok ? { links: response.data } : { links: [], error: response.error });
    }).catch(() => {
      if (!cancelled) setResult({ links: [], error: "Could not load backlinks." });
    });
    return () => { cancelled = true; };
  }, [noteId, refresh]);

  if (result?.error) return <p role="status" className="mt-4 text-sm text-muted-foreground">{result.error}</p>;
  if (!result?.links.length) return null;
  return (
    <section aria-label="Linked from" className="mt-6 border-t border-border/60 pt-4">
      <h2 className="text-sm font-semibold">Linked from</h2>
      <ul className="mt-2 space-y-3">
        {result.links.map(({ id, title, excerpt }) => (
          <li key={id} className="min-w-0 text-sm">
            <a href={noteHref(id)} target="_blank" rel="noopener noreferrer" className="break-words font-medium underline underline-offset-2">{title}</a>
            {excerpt && <p className="line-clamp-2 break-words text-muted-foreground">{excerpt}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
