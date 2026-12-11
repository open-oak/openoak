"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { readColorMode, useColorMode, type ColorMode } from "../../../shared/theme/use-color-mode";
import { ACCOUNT_MODE_KEY } from "@/lib/color-mode";

const subscribe = () => () => {};
const readSavedMode = () => readColorMode(ACCOUNT_MODE_KEY);
const serverMode = () => null;

// ColorModeScript applies the saved mode before each page paints, so only the
// picker needs state. A layout-level provider around server children caused
// duplicated page content after hydration.
export function ColorModePicker() {
  const id = useId();
  const savedMode = useSyncExternalStore(subscribe, readSavedMode, serverMode);
  const [selectedMode, setMode] = useState<ColorMode | null>(null);
  const mode = selectedMode ?? savedMode;
  useColorMode(mode, ACCOUNT_MODE_KEY);

  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id}>Color mode</label>
      <select
        id={id}
        className="min-h-11 rounded-lg border bg-card px-3 text-card-foreground"
        value={mode ?? "auto"}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setMode(value === "light" || value === "dark" ? value : "auto");
        }}
      >
        <option value="auto">Auto</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </div>
  );
}
