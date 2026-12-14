import { AppLoadingScreen } from "@openoak/shared/chrome/app-loading";

export default function Loading() {
  return (
    <main className="kanban-shell">
      <div className="persistent-background" aria-hidden />
      <AppLoadingScreen title="Opening OpenKanban" description="Checking your session." />
    </main>
  );
}
