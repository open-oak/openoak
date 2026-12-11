"use client";

import {
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  Flag,
  ListTodo,
  Star,
} from "lucide-react";
import type { ListIconId } from "@/lib/kanban-data";
import { cn } from "@openoak/shared/lib/utils";
import type { SyncStatus } from "./constants";
import { SaveStatus, type SaveState } from "@openoak/shared/chrome/save-status";

const saveStates: Record<SyncStatus, SaveState> = {
  loading: "syncing",
  saving: "saving",
  synced: "saved",
  conflict: "needs-review",
  offline: "offline",
};

export function SyncBadge({ status, compact, className }: { status: SyncStatus; compact?: boolean; className?: string }) {
  return (
    <SaveStatus
      state={saveStates[status]}
      variant={compact ? "compact" : "full"}
      className={cn(!compact && "h-10 rounded-xl", className)}
      title={status === "offline" ? "Offline: changes are saved on this device" : undefined}
    />
  );
}

export function ListIcon({ icon, className }: { icon: ListIconId; className?: string }) {
  const iconClassName = cn("size-4", className);
  switch (icon) {
    case "clock":
      return <Clock3 className={iconClassName} aria-hidden="true" />;
    case "check":
      return <CheckCircle2 className={iconClassName} aria-hidden="true" />;
    case "flag":
      return <Flag className={iconClassName} aria-hidden="true" />;
    case "briefcase":
      return <Briefcase className={iconClassName} aria-hidden="true" />;
    case "star":
      return <Star className={iconClassName} aria-hidden="true" />;
    case "calendar":
      return <CalendarDays className={iconClassName} aria-hidden="true" />;
    case "todo":
      return <ListTodo className={iconClassName} aria-hidden="true" />;
    case "circle":
    default:
      return <Circle className={iconClassName} aria-hidden="true" />;
  }
}
