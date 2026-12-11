"use client";

import { useEffect, useEffectEvent } from "react";
import { notify } from "@openoak/shared/chrome/toaster";

export function ActionNotice({ notice, onDismiss, onUndo, busy }: {
  notice: { tone: "success" | "error"; message: string; undo?: boolean };
  onDismiss: () => void; onUndo: () => void; busy: boolean;
}) {
  const dismiss = useEffectEvent(onDismiss);
  const undo = useEffectEvent(() => {
    if (busy) return false;
    onUndo();
    return true;
  });

  useEffect(() => {
    let active = true;
    const dismissCurrent = () => {
      if (active) dismiss();
    };
    const id = notify[notice.tone](notice.message, {
      onDismiss: dismissCurrent,
      onAutoClose: dismissCurrent,
      action: notice.undo ? {
        label: "Undo",
        onClick: (event) => {
          if (!active || !undo()) event.preventDefault();
          else active = false;
        },
      } : undefined,
    });

    return () => {
      // Replacing a notice must not clear its successor or the new Undo batch.
      active = false;
      notify.dismiss(id);
    };
  }, [notice]);

  return null;
}
