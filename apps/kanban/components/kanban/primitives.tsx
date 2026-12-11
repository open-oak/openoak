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
import { cn } from "@/lib/utils";
import type { SyncStatus } from "./constants";
import { SaveStatus, type SaveState } from "@openoak/shared/chrome/save-status";

const saveStates: Record<SyncStatus, SaveState> = {
  loading: "syncing",
  saving: "saving",
  synced: "saved",
  conflict: "needs-review",
  offline: "offline",
};

export function SyncBadge({ status, compact }: { status: SyncStatus; compact?: boolean }) {
  return (
    <SaveStatus
      state={saveStates[status]}
      variant={compact ? "compact" : "full"}
      className={cn("sync-badge", `sync-badge-${status}`)}
      title={status === "offline" ? "Offline: changes are saved on this device" : undefined}
    />
  );
}

export function Toggle({ checked }: { checked: boolean }) {
  return (
    <span className={cn("toggle-shell", checked && "toggle-shell-on")} aria-hidden="true">
      <span />
    </span>
  );
}

export function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="settings-section">
      <p className="section-label">{title}</p>
      <div className="settings-row-group">{children}</div>
    </section>
  );
}

export function ActionRow({
  icon,
  label,
  sublabel,
  trailing,
  onClick,
  destructive,
  children,
}: {
  icon?: React.ReactNode;
  label: React.ReactNode;
  sublabel?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  destructive?: boolean;
  children?: React.ReactNode;
}) {
  const content = (
    <>
      {icon && <span className="action-row-icon">{icon}</span>}
      <span className="action-row-text">
        <strong>{label}</strong>
        {sublabel && <small>{sublabel}</small>}
      </span>
      {children}
      {trailing && <span className="action-row-trailing">{trailing}</span>}
    </>
  );

  const className = cn("action-row", destructive && "destructive-row", !onClick && "static-row");
  if (!onClick) return <div className={className}>{content}</div>;
  return (
    <button type="button" className={className} onClick={onClick}>
      {content}
    </button>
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
