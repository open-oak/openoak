"use client";

import { useState, type KeyboardEvent } from "react";
import { isEditingTarget } from "./editing-target";

export type ReorderDirection = -1 | 1;

export const reorderLiveRegionProps = { "aria-live": "polite", "aria-atomic": true } as const;

export function useKeyboardReorder<Item>(
  onMove: (
    item: Item, direction: ReorderDirection, event: KeyboardEvent,
  ) => { position: number; total: number } | void,
) {
  const [announcement, setAnnouncement] = useState({ text: "", revision: 0 });

  // Render the text in a keyed child of a persistent live region.
  function announce(position: number, total: number) {
    setAnnouncement(({ revision }) => ({
      text: `Moved to position ${position} of ${total}`,
      revision: revision + 1,
    }));
  }

  return {
    announcement,
    announce,
    onKeyDown(event: KeyboardEvent, item: Item) {
      if (event.defaultPrevented || event.nativeEvent.isComposing || !event.altKey ||
          event.ctrlKey || event.metaKey || event.shiftKey || isEditingTarget(event.target)) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const result = onMove(item, event.key === "ArrowUp" ? -1 : 1, event);
      if (result) announce(result.position, result.total);
    },
  };
}
