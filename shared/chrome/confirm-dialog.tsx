"use client";

import { useRef, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "danger",
  icon,
  onCancel,
  onConfirm,
  returnFocus,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  tone?: "danger" | "neutral";
  icon?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  returnFocus?: () => void;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <AlertDialogContent
        className="w-[calc(100%-2rem)] bg-[var(--solid-card,var(--card))] data-[size=default]:max-w-[25rem] data-[size=default]:sm:max-w-[25rem]"
        {...(!description && { "aria-describedby": undefined })}
        onOpenAutoFocus={() => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocus) returnFocus();
          else if (opener.current?.isConnected) opener.current.focus();
        }}
      >
        <AlertDialogHeader>
          {tone === "neutral" && icon && <AlertDialogMedia aria-hidden="true">{icon}</AlertDialogMedia>}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col">
          <AlertDialogCancel size="form">Cancel</AlertDialogCancel>
          <AlertDialogAction size="form" variant={tone === "danger" ? "destructive" : "default"} onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
