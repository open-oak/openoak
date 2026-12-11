"use client";

import type { ComponentProps } from "react";
import { ActionsMenuRoot, ActionsMenuTrigger } from "@openoak/shared/chrome/actions-menu";
import { Button } from "@openoak/shared/ui/button";

// Keep the board toolbar's existing mount point until it can import the menu directly.
export { ActionsMenuRoot as Popover };

export function PopoverTrigger({ children, ...props }: ComponentProps<typeof ActionsMenuTrigger>) {
  return (
    <ActionsMenuTrigger {...props}>
      <Button asChild size="icon-touch" variant="ghost">{children}</Button>
    </ActionsMenuTrigger>
  );
}
