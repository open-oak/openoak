"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type MouseEvent, type DragEvent } from "react";

type Point = { clientX: number; clientY: number };

type TouchHoldOptions<Item> = {
  onActivate: (item: Item, point: Point) => void;
  onMove: (item: Item, point: Point) => void;
  onDrop: (item: Item, point: Point) => void;
  onCancel: (item: Item) => void;
  haptics?: boolean;
};

/**
 * Bind getHoldProps to each drag source. The item can be an ID or any
 * stable drag payload. Hit testing and updates belong to the caller.
 */
export function useTouchHold<Item>(options: TouchHoldOptions<Item>) {
  const gesture = useRef<AbortController | null>(null);
  const clickToSuppress = useRef<HTMLElement | null>(null);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  }, [options]);

  useEffect(() => () => gesture.current?.abort(), []);

  function start(event: ReactPointerEvent<HTMLElement>, item: Item) {
    clickToSuppress.current = null;
    const { pointerId, pointerType, currentTarget: source, clientX, clientY } = event;
    if (event.defaultPrevented || !event.isPrimary || event.button !== 0 ||
        (pointerType !== "touch" && pointerType !== "pen") || gesture.current) return;

    const controller = new AbortController();
    gesture.current = controller;
    const { signal } = controller;
    const document = source.ownerDocument;
    const window = document.defaultView;
    let active = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function activate(point: Point) {
      if (!source.isConnected) {
        controller.abort();
        return;
      }

      active = true;
      clickToSuppress.current = source;
      // Keep tracking outside the row. The document listeners also work
      // when capture is unavailable.
      if (source.setPointerCapture) {
        try {
          source.setPointerCapture(pointerId);
        } catch {
          // The browser can release a pointer before the timer fires.
        }
      }
      if (latest.current.haptics !== false && pointerType === "touch") window?.navigator.vibrate?.(20);
      latest.current.onActivate(item, point);
    }

    function cancel() {
      controller.abort();
      if (active) latest.current.onCancel(item);
    }

    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      gesture.current = null;
    }, { once: true });

    if (pointerType === "touch") {
      timer = setTimeout(() => activate({ clientX, clientY }), 400);
      // A PointerEvent cannot cancel native touch scrolling. Register a
      // non-passive listener before the first move and allow normal swipes
      // until the hold has activated.
      document.addEventListener("touchmove", (move) => {
        if (active && move.cancelable) move.preventDefault();
      }, { signal, passive: false });
    }

    document.addEventListener("pointermove", (move) => {
      if (move.pointerId !== pointerId) return;
      if (!source.isConnected) {
        cancel();
        return;
      }

      if (!active) {
        const distance = Math.hypot(move.clientX - clientX, move.clientY - clientY);
        if (pointerType === "touch") {
          if (distance > 10) cancel();
          return;
        }
        if (distance < 8) return;
        activate(move);
      }

      latest.current.onMove(item, move);
    }, { signal });

    document.addEventListener("pointerup", (up) => {
      if (up.pointerId !== pointerId) return;
      controller.abort();
      if (!active) return;
      if (source.isConnected) latest.current.onDrop(item, up);
      else latest.current.onCancel(item);
    }, { signal });
    document.addEventListener("pointercancel", (cancelled) => {
      if (cancelled.pointerId === pointerId) cancel();
    }, { signal });
    document.addEventListener("pointerdown", (down) => {
      if (down.pointerId !== pointerId) cancel();
    }, { signal, capture: true });
    window?.addEventListener("blur", cancel, { signal });
  }

  return (item: Item) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => start(event, item),
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (event.detail === 0 || clickToSuppress.current !== event.currentTarget) return;
      clickToSuppress.current = null;
      event.preventDefault();
      event.stopPropagation();
    },
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (gesture.current) event.preventDefault();
    },
    onDragStartCapture: (event: DragEvent<HTMLElement>) => {
      if (!gesture.current) return;
      event.preventDefault();
      event.stopPropagation();
    },
  });
}
