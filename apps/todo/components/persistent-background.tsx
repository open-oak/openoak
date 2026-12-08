"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/store/app-store";
import { useInitialAppData } from "@/components/store-initializer";
import { pageAppearance } from "@/lib/page-appearance";
import { WallpaperLayers } from "../../../shared/appearance/wallpaper-layers";

const THEME_FADE_DURATION = 220;

export default function PersistentBackground() {
  const bg = useAppStore((s) => s.currentWallpaperBg);
  const pageTheme = useAppStore((s) => s.currentPageTheme);
  const initialData = useInitialAppData();
  const pathname = usePathname();

  // Start from the server data, so the initial HTML already shows the page's
  // wallpaper and theme. The client store is empty until hydration.
  const [initial] = useState(() =>
    initialData ? pageAppearance(pathname, initialData.lists, initialData.userSettings) : null,
  );
  const [baseTheme, setBaseTheme] = useState<string | null>(initial?.theme ?? null);
  const [incomingTheme, setIncomingTheme] = useState<string | null>(null);
  const [themeKey, setThemeKey] = useState(0);
  const [showIncomingTheme, setShowIncomingTheme] = useState(false);
  const [fadingOutBaseTheme, setFadingOutBaseTheme] = useState(false);

  const prevThemeRef = useRef<string | null>(initial?.theme ?? null);
  const pendingThemeRef = useRef<string | null>(initial?.theme ?? null);
  const themeFadeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (pageTheme === undefined || pageTheme === prevThemeRef.current) return;
    if (themeFadeTimeoutRef.current) {
      clearTimeout(themeFadeTimeoutRef.current);
      themeFadeTimeoutRef.current = null;
    }

    const previousTheme = prevThemeRef.current;
    prevThemeRef.current = pageTheme;
    pendingThemeRef.current = pageTheme;

    if (pageTheme === null && previousTheme !== null) {
      queueMicrotask(() => {
        setShowIncomingTheme(false);
        setFadingOutBaseTheme(true);
      });
      themeFadeTimeoutRef.current = setTimeout(() => {
        setBaseTheme(null);
        setFadingOutBaseTheme(false);
        themeFadeTimeoutRef.current = null;
      }, THEME_FADE_DURATION);
      return;
    }

    queueMicrotask(() => {
      setFadingOutBaseTheme(false);
    });

    const frame = requestAnimationFrame(() => {
      setIncomingTheme(pageTheme);
      setThemeKey((k) => k + 1);
      setShowIncomingTheme(true);
    });

    return () => cancelAnimationFrame(frame);
  }, [pageTheme]);

  useEffect(() => {
    return () => {
      if (themeFadeTimeoutRef.current) {
        clearTimeout(themeFadeTimeoutRef.current);
      }
    };
  }, []);

  // Update root data-current-theme attribute for accent color switching
  useEffect(() => {
    if (pageTheme === undefined) return;
    if (pageTheme) {
      document.documentElement.setAttribute("data-current-theme", pageTheme);
    } else {
      document.documentElement.removeAttribute("data-current-theme");
    }
  }, [pageTheme]);

  const handleThemeAnimationEnd = () => {
    setBaseTheme(pendingThemeRef.current);
    setShowIncomingTheme(false);
  };

  return (
    <>
      {/* Base theme layer */}
      <div
        data-theme={baseTheme ?? undefined}
        className="fixed inset-0 pointer-events-none z-0 transition-opacity"
        style={{ opacity: fadingOutBaseTheme ? 0 : 1, transitionDuration: `${THEME_FADE_DURATION}ms` }}
      />
      {/* Incoming theme layer for smooth gradient crossfade */}
      {showIncomingTheme && (
        <div
          key={themeKey}
          data-theme={incomingTheme ?? undefined}
          className="fixed inset-0 pointer-events-none z-0 animate-in fade-in"
          style={{ animationDuration: `${THEME_FADE_DURATION}ms` }}
          onAnimationEnd={handleThemeAnimationEnd}
        />
      )}
      <WallpaperLayers
        background={bg}
        initialBackground={initial?.wallpaper ?? null}
        className="fixed inset-0 pointer-events-none z-0"
        duration={200}
      />
    </>
  );
}
