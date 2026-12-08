"use client";

import { useEffect, useMemo } from "react";
import { createSaveQueue, type NoteSaveStatus } from "@/lib/note-save-queue";
import type { SavePatch } from "@/lib/notes-view";
import type { NoteWriteFailure } from "@/lib/types";
import { SAVE_DELAY_MS } from "./constants";

/** Flush queued notes before leaving. Keep failed drafts available for retry. */
export function useNoteSaving(
  save: (id: string, patch: SavePatch) => Promise<void | NoteWriteFailure>,
  onChange: (id: string, status: NoteSaveStatus | undefined) => void,
) {
  const queue = useMemo(() => createSaveQueue({ delayMs: SAVE_DELAY_MS, save, onChange, canSend: () => navigator.onLine }), [save, onChange]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") queue.flushAll();
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      queue.flushAll();
      if (queue.isBusy()) event.preventDefault();
    };

    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("online", queue.reconnect);
    window.addEventListener("pagehide", queue.flushAll);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("online", queue.reconnect);
      window.removeEventListener("pagehide", queue.flushAll);
      window.removeEventListener("beforeunload", onBeforeUnload);
      queue.flushAll();
    };
  }, [queue]);

  return queue;
}
