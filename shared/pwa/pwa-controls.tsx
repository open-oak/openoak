"use client";

import { useEffect, useState } from "react";
import apps from "./apps.json" with { type: "json" };
import type { PwaApp } from "./metadata";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const INSTALL_DISMISSED = "openoak-install-dismissed";
const INSTALL_FIRST_SEEN = "openoak-install-first-seen";

/** Offers installation from the second day of use until the user dismisses it on this device. */
function installOfferDue() {
  try {
    if (localStorage.getItem(INSTALL_DISMISSED) === "true") return false;
    const today = new Date().toISOString().slice(0, 10);
    const firstSeen = localStorage.getItem(INSTALL_FIRST_SEEN);
    if (!firstSeen) localStorage.setItem(INSTALL_FIRST_SEEN, today);
    return !!firstSeen && firstSeen < today;
  } catch {
    return false;
  }
}

export function PwaControls({ app }: { app: PwaApp }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [ios, setIos] = useState(false);
  const [instructions, setInstructions] = useState(false);
  // Hidden until local storage shows the offer is due, so it never flashes.
  const [dismissed, setDismissed] = useState(true);
  const [offline, setOffline] = useState(false);
  const { name, worker } = apps[app];
  const offerInstall = app !== "account";

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone;
    const onInstallPrompt = (event: Event) => {
      if (standalone) return;
      event.preventDefault();
      if (!offerInstall) return;
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => { setPrompt(null); setIos(false); };
    const onConnection = () => setOffline(!navigator.onLine);
    queueMicrotask(() => {
      onConnection();
      setIos(offerInstall && !standalone && (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)));
      setDismissed(!installOfferDue());
    });
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onConnection);
    window.addEventListener("offline", onConnection);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onConnection);
      window.removeEventListener("offline", onConnection);
    };
  }, [offerInstall]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !window.isSecureContext || !("serviceWorker" in navigator)) return;
    let disposed = false;
    let registration: ServiceWorkerRegistration | undefined;
    // The worker never serves cached app pages, so a waiting update can take
    // over while online without a reload or a notice.
    const activate = () => {
      if (!disposed && navigator.onLine && navigator.serviceWorker.controller) {
        registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
      }
    };
    let installing: ServiceWorker | null = null;
    const onUpdateFound = () => {
      installing?.removeEventListener("statechange", activate);
      installing = registration?.installing ?? null;
      installing?.addEventListener("statechange", activate);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void registration?.update().catch(() => {});
    };
    void navigator.serviceWorker.register(worker, { scope: "/", updateViaCache: "none" }).then((value) => {
      if (disposed) return;
      registration = value;
      activate();
      onUpdateFound();
      registration.addEventListener("updatefound", onUpdateFound);
    }).catch((error) => { console.error(`${name} offline setup failed:`, error); });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", activate);
    return () => {
      disposed = true;
      registration?.removeEventListener("updatefound", onUpdateFound);
      installing?.removeEventListener("statechange", activate);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", activate);
    };
  }, [name, worker]);

  const dismissInstall = () => {
    setDismissed(true);
    try { localStorage.setItem(INSTALL_DISMISSED, "true"); } catch {}
  };
  const install = async () => {
    if (!prompt) { setInstructions(true); return; }
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } finally {
      setPrompt(null);
    }
  };

  return (
    <aside className="pwa-notices" aria-label={`${name} app`}>
      {offline && <div className="pwa-notice pwa-offline-notice" role="status">
        <p>{app === "kanban" ? "You are offline. Saved boards and edits are available on this device." : "You are offline. Connect to view and save changes."}</p>
      </div>}
      {offerInstall && !dismissed && (prompt || ios) && <div className="pwa-notice pwa-install-notice">
        {instructions ? <p>Open the Share menu and choose Add to Home Screen to install {name}.</p> :
          <button type="button" className="pwa-install" onClick={() => { void install().catch(() => {}); }}>Install {name}</button>}
        <button type="button" onClick={dismissInstall} aria-label="Dismiss app installation">Dismiss</button>
      </div>}
    </aside>
  );
}
