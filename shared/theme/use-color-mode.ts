"use client";

import { useEffect } from "react";

export type ColorMode = "auto" | "light" | "dark";

export function readColorMode(storageKey: string): ColorMode {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Use the system mode when storage is unavailable.
  }
  return "auto";
}

export function useColorMode(mode: ColorMode | null, storageKey: string) {
  useEffect(() => {
    if (mode === null) return;

    try {
      localStorage.setItem(storageKey, mode);
    } catch {
      // The preference still applies for this session.
    }

    const systemMode = window.matchMedia("(prefers-color-scheme: dark)");
    const applyMode = () => {
      const dark = mode === "dark" || (mode === "auto" && systemMode.matches);
      const html = document.documentElement;
      html.classList.toggle("dark", dark);
      html.classList.toggle("light", !dark);
    };

    applyMode();
    if (mode === "auto") {
      systemMode.addEventListener("change", applyMode);
      return () => systemMode.removeEventListener("change", applyMode);
    }
  }, [mode, storageKey]);
}
