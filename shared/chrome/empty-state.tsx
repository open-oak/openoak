"use client";

import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 rounded-xl bg-card px-5 py-5 text-center text-card-foreground", className)}>
      <div aria-hidden="true" className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-5">{icon}</div>
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <Button type="button" size="form" className="hover:bg-primary/90" onClick={action.onClick} disabled={action.disabled}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
