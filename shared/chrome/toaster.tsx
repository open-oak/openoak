"use client";

import type { CSSProperties, FocusEvent, MouseEvent } from "react";
import { Toaster as Sonner, toast, type ExternalToast } from "sonner";
import "sonner/dist/styles.css";
import { useIsMobile } from "./use-mobile";

const successDuration = 4000;

type NoticeOptions = Pick<ExternalToast, "action" | "id" | "onAutoClose" | "onDismiss">;

export const notify = {
  success: (message: string, options?: NoticeOptions) => toast.success(message, { ...options, duration: successDuration }),
  info: (message: string, options?: NoticeOptions) => toast.info(message, { ...options, duration: successDuration }),
  error: (message: string, options?: NoticeOptions) => toast.error(message, { ...options, duration: Infinity, closeButton: true }),
  dismiss: (id: string | number) => toast.dismiss(id),
};

// Sonner pauses its timer on hover. Reuse that pause while its controls have focus.
function keepFocusedToastOpen(event: FocusEvent | MouseEvent) {
  const list = (event.target as HTMLElement).closest("[data-sonner-toaster]");
  list?.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true }));
}

function resumeAfterBlur(event: FocusEvent) {
  const list = (event.target as HTMLElement).closest("[data-sonner-toaster]");
  if (list && !list.contains(event.relatedTarget) && !list.matches(":hover")) {
    list.dispatchEvent(new window.MouseEvent("mouseout", { bubbles: true, relatedTarget: event.relatedTarget }));
  }
}

export function Toaster() {
  const mobile = useIsMobile();

  return (
    <div
      onFocus={keepFocusedToastOpen}
      onBlur={resumeAfterBlur}
      onMouseLeave={(event) => {
        const focused = document.activeElement?.closest("[data-sonner-toaster]");
        if (focused && event.currentTarget.contains(focused)) {
          focused.dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true }));
        }
      }}
    >
      <Sonner
        position={mobile ? "bottom-center" : "bottom-right"}
        closeButton
        // Remaining legacy Todo callers only emit errors. New calls set their duration via notify.
        duration={Infinity}
        className="pointer-events-auto font-sans!"
        mobileOffset={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
        toastOptions={{ closeButtonAriaLabel: "Dismiss message" }}
        style={{
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--gray2": "var(--muted)",
          "--border-radius": "var(--radius)",
        } as CSSProperties}
      />
    </div>
  );
}
