"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import { THEMES, WALLPAPERS, type ColorMode, type ThemeId, type WallpaperId } from "./catalogue";

const sectionLabel = "mb-3 px-0.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground";
const darkPreference = "(prefers-color-scheme: dark)";

function subscribeToDarkPreference(onChange: () => void) {
  const media = window.matchMedia(darkPreference);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors duration-200",
          checked ? "bg-foreground" : "bg-border",
        )}
      >
        <span className={clsx(
          "inline-block h-5 w-5 rounded-full bg-background shadow transition-transform duration-200",
          checked ? "translate-x-5" : "translate-x-0.5",
        )} />
      </button>
    </div>
  );
}

export function AppearancePickerBody({
  theme,
  mode,
  wallpaper,
  wallpaperBlur,
  glass,
  onThemeChange,
  onModeChange,
  onWallpaperChange,
  onWallpaperBlurChange,
  onGlassChange,
}: {
  theme: string;
  mode: ColorMode;
  /** A null value means a legacy background outside the catalogue. */
  wallpaper: WallpaperId | null;
  wallpaperBlur: boolean;
  glass: boolean;
  onThemeChange: (theme: ThemeId) => void;
  onModeChange: (mode: ColorMode) => void;
  onWallpaperChange: (wallpaper: WallpaperId) => void;
  onWallpaperBlurChange: (blur: boolean) => void;
  onGlassChange: (glass: boolean) => void;
}) {
  const systemDark = useSyncExternalStore(
    subscribeToDarkPreference,
    () => window.matchMedia(darkPreference).matches,
    () => false,
  );
  const isDarkUI = mode === "dark" || (mode === "auto" && systemDark);
  const hasWallpaper = wallpaper !== "none";

  return (
    <>
      <p className={sectionLabel}>Mode</p>
      <div className="mb-5 flex gap-1 rounded-xl bg-muted/60 p-1">
        {([
          { mode: "light" as const, icon: Sun, label: "Light" },
          { mode: "dark" as const, icon: Moon, label: "Dark" },
          { mode: "auto" as const, icon: Monitor, label: "Auto" },
        ]).map(({ mode: optionMode, icon: Icon, label }) => (
          <button
            key={optionMode}
            type="button"
            aria-pressed={mode === optionMode}
            onClick={() => onModeChange(optionMode)}
            className={clsx(
              "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 !text-xs font-medium transition-all",
              mode === optionMode
                ? "bg-card text-foreground shadow-sm ring-1 ring-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      <p className={sectionLabel}>Theme</p>
      <div className="mb-5 grid grid-cols-6 gap-2.5">
        {THEMES.map((color) => {
          const active = theme === color.id;
          return (
            <button
              key={color.id}
              type="button"
              onClick={() => onThemeChange(color.id)}
              className={clsx(
                "mx-auto flex h-8 w-8 items-center justify-center rounded-full border-2 shadow-sm transition-all hover:scale-125 active:scale-95",
                active ? "border-foreground ring-1 ring-foreground" : "border-border"
              )}
              style={{ backgroundColor: isDarkUI ? color.dark : color.light }}
              title={color.label}
              aria-label={`${color.label} theme`}
              aria-pressed={active}
            >
              {active && <Check className="h-3.5 w-3.5 text-foreground opacity-70" />}
            </button>
          );
        })}
      </div>

      <div className="flex items-baseline justify-between">
        <p className={sectionLabel}>Wallpaper</p>
        <button
          type="button"
          className="text-xs underline underline-offset-2"
          aria-pressed={!hasWallpaper}
          onClick={() => onWallpaperChange("none")}
        >
          None
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {WALLPAPERS.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onWallpaperChange(option.id)}
            className={clsx(
              "relative flex h-16 items-center justify-center overflow-hidden rounded-xl border-2 transition-all hover:scale-105 active:scale-95",
              wallpaper === option.id ? "border-foreground ring-1 ring-foreground" : "border-border"
            )}
            aria-label={`${option.label} wallpaper`}
            aria-pressed={wallpaper === option.id}
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 scale-150 bg-cover bg-center"
              style={{ backgroundImage: `url('${option.thumb}')` }}
            />
            {wallpaper === option.id && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                <Check className="h-5 w-5 text-white" />
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-border/50 pt-4">
        {hasWallpaper && (
          <Toggle label="Wallpaper Blur" checked={wallpaperBlur} onChange={onWallpaperBlurChange} />
        )}
        <Toggle label="Transparent UI" checked={glass} onChange={onGlassChange} />
      </div>
    </>
  );
}
