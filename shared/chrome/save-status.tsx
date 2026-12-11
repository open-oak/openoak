"use client";

import { AlertCircle, Check, CloudOff, LoaderCircle } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

const states = {
  saving: { label: "Saving…", icon: LoaderCircle, pending: true },
  saved: { label: "Saved", icon: Check },
  "not-saved": { label: "Not saved", icon: AlertCircle, attention: true },
  offline: { label: "Offline", icon: CloudOff, attention: true },
  syncing: { label: "Syncing…", icon: LoaderCircle, pending: true },
  "needs-review": { label: "Needs review", icon: AlertCircle, attention: true },
} as const;

export type SaveState = keyof typeof states;

export function SaveStatus({
  state,
  variant = "full",
  onRetry,
  className,
  title,
}: {
  state: SaveState;
  variant?: "compact" | "full";
  onRetry?: () => void;
  className?: string;
  title?: string;
}) {
  const status = states[state];
  const Icon = status.icon;

  return (
    <div
      data-save-status={state}
      data-variant={variant}
      className={cn(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold",
        variant === "compact" ? "gap-1.5 px-2 text-xs" : "min-w-[5.625rem] gap-2 px-3 text-xs",
        className,
      )}
      title={title}
    >
      <span role="status" className={cn(
        "inline-flex items-center gap-1.5",
        "attention" in status ? "text-destructive" : "text-muted-foreground",
      )}>
        <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", "pending" in status && "motion-safe:animate-spin")} />
        {status.label}
      </span>
      {state === "not-saved" && onRetry && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>Retry</Button>
      )}
    </div>
  );
}
