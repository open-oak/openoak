"use client";

import type { ComponentProps } from "react";
import { ConfirmDialog as SharedConfirmDialog } from "@openoak/shared/chrome/confirm-dialog";

type Props = Omit<ComponentProps<typeof SharedConfirmDialog>, "description"> & { message: string };

export function ConfirmDialog({ message, ...props }: Props) {
  return <SharedConfirmDialog {...props} description={message} />;
}
