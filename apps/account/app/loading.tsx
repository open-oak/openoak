import { Logo } from "@/components/logo";

export default function Loading() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <div className="flex flex-col items-center gap-5 text-center">
        <Logo className="text-3xl" />
        <div className="size-8 animate-spin rounded-full border-2 border-border border-t-primary motion-reduce:animate-none" aria-hidden />
        <p className="text-sm font-semibold text-muted-foreground" role="status">
          Preparing OpenOak
        </p>
      </div>
    </main>
  );
}
