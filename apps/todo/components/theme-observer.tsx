"use client";

import { useAppStore } from "@/store/app-store";
import { useColorMode } from "../../../shared/theme/use-color-mode";

export function ThemeObserver() {
  const colorMode = useAppStore((state) => state.colorMode);
  useColorMode(colorMode, "theme-mode");
  return null;
}
