import type { ReactNode } from "react";
import { cn } from "../lib/utils";

/**
 * The first-load state of an app. It stays invisible for --delay-loading-status,
 * so a fast load goes straight to the content. Pass delayed={false} for a state
 * that needs attention at once, and busy={false} when nothing is loading, such
 * as after a sync failure.
 */
export function AppLoadingScreen({
  title,
  description,
  delayed = true,
  busy = true,
  children,
}: {
  title: string;
  description?: ReactNode;
  delayed?: boolean;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh w-full items-center justify-center px-6">
      <div className={cn("app-panel-solid flex min-h-48 w-full max-w-sm flex-col items-center justify-center gap-5 px-6 py-7 text-center", delayed && "openoak-delayed-status")}>
        {busy && <div className="size-9 animate-spin rounded-full border-2 border-primary/25 border-t-primary" aria-hidden />}
        <div className="space-y-1">
          <p className="text-base font-semibold text-foreground" role="status">{title}</p>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}
