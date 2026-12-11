import type { ComponentProps, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";

export function AuthCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn(
      "w-full rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm",
      className,
    )}>
      {children}
    </div>
  );
}

export function AuthField({
  id,
  label,
  action,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "size"> & {
  id: string;
  label: string;
  action?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {action}
      </div>
      <Input size="form" id={id} {...props} />
    </div>
  );
}

export function AuthMessage({
  children,
  tone = "error",
  className,
}: {
  children: ReactNode;
  tone?: "error" | "info";
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-lg border px-3 py-2 text-sm",
        tone === "error" ? "border-destructive/40 text-destructive" : "border-border bg-muted text-foreground",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function AuthSubmitButton({
  children,
  className,
  loading = false,
  loadingLabel,
  disabled,
  type = "submit",
  ...props
}: Omit<ComponentProps<typeof Button>, "size" | "asChild"> & {
  loading?: boolean;
  loadingLabel?: string;
}) {
  return (
    <Button
      {...props}
      type={type}
      size="form"
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn("w-full gap-2 hover:opacity-90", className)}
    >
      {loading && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
      {loading ? (loadingLabel ?? children) : children}
    </Button>
  );
}
