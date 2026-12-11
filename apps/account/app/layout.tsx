import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AccountColorMode } from "@/components/account-color-mode";
import { ACCOUNT_MODE_KEY } from "@/lib/color-mode";
import { ColorModeScript } from "../../../shared/theme/color-mode-script";
import { ThemeColorSync } from "../../../shared/theme/theme-color-sync";
import { pwaMetadata, pwaThemeColor } from "../../../shared/pwa/metadata";
import { PwaControls } from "../../../shared/pwa/pwa-controls";
import "../../../shared/pwa/pwa.css";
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
        <AccountColorMode>{children}</AccountColorMode>
        <PwaControls app="account" />
      </body>
    </html>
  );
}
