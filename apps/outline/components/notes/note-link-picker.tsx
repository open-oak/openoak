"use client";

import { useEffect, useRef, useState } from "react";
import { searchNoteTitles } from "@/app/actions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@openoak/shared/ui/dialog";
import { Input } from "@openoak/shared/ui/input";

type Choice = { id: string; title: string };

export function NoteLinkPicker({
  onClose,
  onChoose,
  onRestoreFocus,
}: {
  onClose: () => void;
  onChoose: (choice: Choice) => void;
  onRestoreFocus: () => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; choices: Choice[]; error: string | null }>();
  const inputRef = useRef<HTMLInputElement>(null);
  const choices = result?.query === query ? result.choices : [];
  const pending = result?.query !== query;

  useEffect(() => {
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      try {
        const response = await searchNoteTitles(query);
        if (!cancelled) {
          setResult(response.ok
            ? { query, choices: response.data, error: null }
            : { query, choices: [], error: response.error });
        }
      } catch {
        if (!cancelled) setResult({ query, choices: [], error: "Could not search notes." });
      }
    }, query ? 180 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [query]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="top-[calc(var(--notes-viewport-offset-top,0px)_+_var(--notes-viewport-height,100dvh)_/_2)] max-h-[calc(var(--notes-viewport-height,100dvh)_-_2rem)] overflow-y-auto"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
        onKeyDown={(event) => {
          if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-note-choice]"));
          if (!buttons.length) return;
          const index = buttons.findIndex((button) => button === document.activeElement);
          if (event.key === "Enter") {
            if (document.activeElement !== inputRef.current) return;
            event.preventDefault();
            onChoose(choices[0]);
            return;
          }
          event.preventDefault();
          if (event.key === "ArrowDown") buttons[Math.min(index + 1, buttons.length - 1)].focus();
          else if (index <= 0) inputRef.current?.focus();
          else buttons[index - 1].focus();
        }}
      >
        <DialogTitle>Link to a note</DialogTitle>
        <DialogDescription className="sr-only">Find a note by its title.</DialogDescription>
        <Input ref={inputRef} aria-label="Search note titles" placeholder="Search note titles" value={query} onChange={(event) => setQuery(event.target.value)} />
        {choices.length > 0 ? (
          <ul className="max-h-[min(16rem,35dvh)] overflow-y-auto">
            {choices.map((choice) => (
              <li key={choice.id}>
                <button
                  type="button"
                  data-note-choice
                  className="min-h-11 w-full break-words rounded-lg px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted"
                  onClick={() => onChoose(choice)}
                >
                  {choice.title}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-muted-foreground">
            {pending ? "Searching notes..." : result?.error ?? "No notes found."}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
