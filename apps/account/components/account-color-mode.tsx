"use client";

import { createContext, useContext, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { readColorMode, useColorMode, type ColorMode } from "../../../shared/theme/use-color-mode";
import { ACCOUNT_MODE_KEY } from "@/lib/color-mode";

const ColorModeContext = createContext<{
  mode: ColorMode | null;
  setMode: (mode: ColorMode) => void;
} | null>(null);

const subscribe = () => () => {};
const readSavedMode = () => readColorMode(ACCOUNT_MODE_KEY);
const serverMode = () => null;

export function AccountColorMode({ children }: { children: ReactNode }) {
  const savedMode = useSyncExternalStore(subscribe, readSavedMode, serverMode);
  const [selectedMode, setMode] = useState<ColorMode | null>(null);
  const mode = selectedMode ?? savedMode;
  useColorMode(mode, ACCOUNT_MODE_KEY);

  return <ColorModeContext.Provider value={{ mode, setMode }}>{children}</ColorModeContext.Provider>;
}

export function ColorModePicker() {
  const id = useId();
  const preference = useContext(ColorModeContext);
  if (!preference) return null;

  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id}>Color mode</label>
      <select
        id={id}
        className="min-h-11 rounded-lg border bg-card px-3 text-card-foreground"
        value={preference.mode ?? "auto"}
        onChange={(event) => {
          const value = event.currentTarget.value;
          preference.setMode(value === "light" || value === "dark" ? value : "auto");
        }}
      >
        <option value="auto">Auto</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </div>
  );
}
