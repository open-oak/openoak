import { AppLoadingScreen } from "@openoak/shared/chrome/app-loading";

export default function Loading() {
  return (
    <main className="notes-root">
      <AppLoadingScreen title="Opening OpenOutline" description="Checking your session." />
    </main>
  );
}
