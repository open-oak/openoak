"use client";

import { Menu } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

export function MobileHeader({
  title,
  trailing,
  onOpenMenu,
  menuOpen,
  menuLabel = "Open menu",
  menuButtonRef,
  className,
}: {
  title: ReactNode;
  trailing?: ReactNode;
  onOpenMenu: () => void;
  menuOpen: boolean;
  menuLabel?: string;
  menuButtonRef?: Ref<HTMLButtonElement>;
  className?: string;
}) {
  return (
    <header className={cn("flex h-14 shrink-0 items-center gap-2 border-b bg-surface-glass px-3 md:hidden", className)}>
      <Button
        ref={menuButtonRef}
        type="button"
        variant="ghost"
        size="icon-touch"
        aria-label={menuLabel}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={onOpenMenu}
      >
        <Menu aria-hidden="true" />
      </Button>
      <div className="min-w-0 flex-1 truncate font-semibold">{title}</div>
      {trailing && <div className="flex shrink-0 items-center gap-1">{trailing}</div>}
    </header>
  );
}
