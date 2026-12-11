"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

export function SettingsDialog({
  open,
  onClose,
  title = "Settings",
  description,
  onBack,
  returnFocus,
  className,
  bodyClassName,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  onBack?: () => void;
  returnFocus?: (opener: HTMLElement | null) => void;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const headerButton = useRef<HTMLButtonElement>(null);

  const previousTitle = useRef(title);

  useEffect(() => {
    if (open && title !== previousTitle.current) headerButton.current?.focus();
    previousTitle.current = title;
  }, [open, title]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "inset-0 flex h-dvh w-full max-w-none flex-col gap-0 overflow-hidden rounded-none",
          "bg-[var(--solid-card,var(--card))] p-0 ring-0 translate-x-0 translate-y-0 sm:max-w-none",
          "max-md:pt-[env(safe-area-inset-top)] max-md:pr-[env(safe-area-inset-right)] max-md:pb-[env(safe-area-inset-bottom)] max-md:pl-[env(safe-area-inset-left)]",
          "md:inset-auto md:top-1/2 md:left-1/2 md:h-auto md:max-h-[85dvh] md:max-w-[520px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:ring-1",
          className,
        )}
        {...(!description && { "aria-describedby": undefined })}
        onOpenAutoFocus={(event) => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          event.preventDefault();
          headerButton.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = opener.current;
          const bounds = target?.getBoundingClientRect();
          if (target?.isConnected && target !== document.body && bounds
            && bounds.right > 0 && bounds.bottom > 0
            && bounds.left < window.innerWidth && bounds.top < window.innerHeight) {
            target.focus();
          }
          if (document.activeElement === document.body || document.activeElement !== target) returnFocus?.(target);
        }}
      >
        <DialogHeader className="shrink-0 flex-row items-center gap-2 border-b border-border/50 px-3 py-2 text-left">
          <Button
            ref={headerButton}
            type="button"
            variant="ghost"
            className="h-11 text-muted-foreground"
            aria-label={onBack ? "Back to settings" : "Close settings"}
            onClick={onBack ?? onClose}
          >
            {onBack ? "Back" : "Close"}
          </Button>
          <div className="min-w-0">
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </div>
        </DialogHeader>
        <div key={title} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain p-5", bodyClassName)}>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
