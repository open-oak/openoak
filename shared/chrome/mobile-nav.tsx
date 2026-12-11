"use client";

import { X } from "lucide-react";
import { useRef, type ReactNode, type RefObject } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "../ui/sheet";

export function MobileNav({
  open,
  onOpenChange,
  title,
  triggerRef,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
  className?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        inert={!open}
        className={cn(
          "data-[side=left]:w-[min(calc(100%-2rem),24rem)] data-[side=left]:sm:max-w-none gap-0 bg-card shadow-overlay",
          "pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
          className,
        )}
        overlayClassName="bg-black/25"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          closeRef.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A navigation action can open another dialog, which owns focus.
          const active = closeRef.current?.ownerDocument.activeElement ?? document.activeElement;
          if (!active?.closest('[role="dialog"]')) {
            triggerRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3">
          <SheetTitle className="truncate font-semibold">{title}</SheetTitle>
          <SheetClose asChild>
            <Button ref={closeRef} type="button" variant="ghost" size="icon-touch" aria-label="Close navigation">
              <X aria-hidden="true" />
            </Button>
          </SheetClose>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
