import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ACCOUNT_MODE_KEY } from "@/lib/color-mode";
import { ColorModeScript } from "@openoak/shared/theme/color-mode-script";
import { ThemeColorSync } from "@openoak/shared/theme/theme-color-sync";
import { pwaMetadata, pwaThemeColor } from "@openoak/shared/pwa/metadata";
import { PwaControls } from "@openoak/shared/pwa/pwa-controls";
import "@openoak/shared/pwa/pwa.css";
import "./globals.css";

// The request CSP supplies a fresh nonce for the scripts that hydrate the PWA
// controls and account forms, including public recovery pages.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  ...pwaMetadata("account"),
  title: "OpenOak Account",
  description: "Unified account management for OpenOak apps.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: pwaThemeColor,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") || undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ColorModeScript storageKey={ACCOUNT_MODE_KEY} nonce={nonce} />
      </head>
      <body>
        <ThemeColorSync />
        {children}
        <PwaControls app="account" />
      </body>
    </html>
  );
}
