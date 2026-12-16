"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@openoak/shared/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@openoak/shared/ui/sheet";

const CLOSE_ANIMATION_MS = 200;

export function MobileOverlay({
  children,
  onClose,
  focusSearch,
}: {
  children: (requestClose: () => void) => ReactNode;
  onClose: () => void;
  focusSearch: boolean;
}) {
  const [open, setOpen] = useState(true);
  const closeRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const requestClose = useCallback(() => setOpen(false), []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (open) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : CLOSE_ANIMATION_MS;
    const timeout = window.setTimeout(() => onCloseRef.current(), delay);
    return () => window.clearTimeout(timeout);
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => { if (!nextOpen) requestClose(); }}>
      <SheetContent
        ref={contentRef}
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          const search = focusSearch ? contentRef.current?.querySelector<HTMLInputElement>('input[type="search"]') : null;
          const target = search ?? closeRef.current;
          if (target) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          }
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        overlayClassName="!bg-black/25 !duration-200"
        className="notes-mobile-sheet !w-full !max-w-none border-0 bg-transparent shadow-none !duration-200 !ease-out data-[side=left]:data-open:slide-in-from-left-full data-[side=left]:data-closed:slide-out-to-left-full md:hidden"
      >
        <SheetTitle className="sr-only">OpenOutline navigation</SheetTitle>
        <Button ref={closeRef} type="button" variant="ghost" size="form" className="absolute right-3.5 top-[calc(0.5rem+0.375rem)] z-10 h-11" onClick={requestClose}>
          Close
        </Button>
        <div className="min-h-0 flex-1 [&>*]:h-full">{children(requestClose)}</div>
      </SheetContent>
    </Sheet>
  );
}
