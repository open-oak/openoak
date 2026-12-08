"use client";

import { Check, Sun, Moon, Monitor } from "lucide-react";
import { useState, useTransition, useEffect, useOptimistic } from "react";
import { updateAppearance } from "@/app/appearance-actions";
import {
  applyAppearancePatch,
  BACKGROUNDS,
  THEME_COLORS,
  type AppearancePatch,
  type AppearanceSelection,
} from "@/lib/appearance-options";
import { toast } from "sonner";
import { cn, parseBackground, encodeBackground, getBackgroundWithStaticBlur } from "@/lib/utils";
import type { SmartListType } from "@/lib/types";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SheetHandle, SheetMenuScrollArea, bottomSheetContentClass } from "@/components/sheet-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAppStore } from "@/store/app-store";

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors duration-200",
        checked ? "bg-foreground" : "bg-border"
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 rounded-full bg-background shadow transition-transform duration-200",
          checked ? "translate-x-5" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

const sectionLabel = "text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-3 px-0.5";

export default function AppearancePicker({
  currentTheme,
  currentBg,
  listId,
  smartListType,
  open,
  onOpenChange,
  anchor,
}: {
  currentTheme?: string | null;
  currentBg?: string | null;
  listId?: string;
  smartListType?: SmartListType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: { top: number; right: number } | null;
}) {
  const [, startTransition] = useTransition();
  const isMobile = useIsMobile();
  const colorMode = useAppStore((s) => s.colorMode);
  const setColorMode = useAppStore((s) => s.setColorMode);
  const glassEnabled = useAppStore((s) => s.glassEnabled);
  const setGlassEnabled = useAppStore((s) => s.setGlassEnabled);
  const setWallpaper = useAppStore((s) => s.setWallpaper);
  const setCurrentPageTheme = useAppStore((s) => s.setCurrentPageTheme);

  // For UI swatches, we need to know if we're "effectively" dark
  const [isDarkUI, setIsDarkUI] = useState(false);

  const [selection, selectAppearance] = useOptimistic(
    { themeColor: currentTheme || "default", backgroundImage: currentBg ?? null },
    applyAppearancePatch,
  );
  const { bg: localBgValue, blur } = parseBackground(selection.backgroundImage);
  const isBlurEnabled = blur > 0;
  const hasWallpaper = Boolean(localBgValue) && localBgValue !== "none";

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      if (colorMode === "dark") setIsDarkUI(true);
      else if (colorMode === "light") setIsDarkUI(false);
      else setIsDarkUI(mq.matches);
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [colorMode]);

  // Show the choice on the page at once; the server render confirms it later.
  const showOnPage = ({ themeColor, backgroundImage }: AppearanceSelection) => {
    const { bg, blur: bgBlur } = parseBackground(backgroundImage);
    setWallpaper(bg && bg !== "none" ? getBackgroundWithStaticBlur(bg, bgBlur) : null);
    setCurrentPageTheme(themeColor !== "default" ? themeColor : null);
  };

  const save = (patch: AppearancePatch) => {
    const previous = selection;
    showOnPage(applyAppearancePatch(previous, patch));
    startTransition(async () => {
      selectAppearance(patch);
      const result = await updateAppearance(patch, listId ? { listId } : { smartListType });
      if (result?.error) {
        showOnPage(previous);
        toast.error(result.error);
      }
    });
  };

  const pickerBody = (
    <>
      {/* Mode */}
      <p className={sectionLabel}>Mode</p>
      <div className="flex gap-1 mb-5 bg-muted/60 rounded-xl p-1">
        {([
          { mode: "light" as const, icon: Sun, label: "Light" },
          { mode: "dark" as const, icon: Moon, label: "Dark" },
          { mode: "auto" as const, icon: Monitor, label: "Auto" },
        ]).map(({ mode, icon: Icon, label }) => (
          <button
            key={mode}
            onClick={() => setColorMode(mode)}
            className={cn(
              "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-all",
              colorMode === mode
                ? "bg-card text-foreground shadow-sm ring-1 ring-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Theme */}
      <p className={sectionLabel}>Theme</p>
      <div className="grid grid-cols-6 gap-2.5 mb-5">
        {THEME_COLORS.map((color) => {
          const isActive = selection.themeColor === color.value;
          return (
            <button
              key={color.value}
              onClick={() => save({ themeColor: color.value })}
              aria-pressed={isActive}
              className={cn(
                "w-8 h-8 rounded-full border-2 flex items-center justify-center transition-all hover:scale-125 active:scale-95 shadow-sm mx-auto",
                isActive ? "border-foreground ring-1 ring-foreground" : "border-border"
              )}
              style={
                color.value === "default"
                  ? { background: "var(--background)" }
                  : { backgroundColor: isDarkUI ? color.darkColor : color.lightColor }
              }
              title={color.label}
            >
              {isActive && <Check className="w-3.5 h-3.5 text-foreground opacity-70" />}
            </button>
          );
        })}
      </div>

      {/* Wallpaper */}
      <div className="flex items-baseline justify-between">
        <p className={sectionLabel}>Wallpaper</p>
        <button
          type="button"
          className="text-xs underline underline-offset-2"
          aria-pressed={!hasWallpaper}
          onClick={() => save({ backgroundImage: null })}
        >
          None
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {BACKGROUNDS.map((bg, index) => (
          <button
            key={bg.id}
            aria-label={`Wallpaper ${index + 1}`}
            aria-pressed={localBgValue === bg.value}
            onClick={() => save({ backgroundImage: encodeBackground(bg.value, isBlurEnabled ? 1 : 0) })}
            className={cn(
              "h-16 rounded-xl border-2 flex items-center justify-center transition-all hover:scale-105 active:scale-95 relative overflow-hidden",
              localBgValue === bg.value ? "border-foreground ring-1 ring-foreground" : "border-border"
            )}
          >
            <span
              aria-hidden="true"
              className="absolute inset-0 scale-150 bg-cover bg-center"
              style={{ backgroundImage: `url('${bg.preview}')` }}
            />
            {localBgValue === bg.value && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                <Check className="w-5 h-5 text-white" />
              </div>
            )}
          </button>
        ))}
      </div>

      {/* Toggles */}
      <div className="mt-4 pt-4 border-t border-border/50 flex flex-col gap-3">
        {hasWallpaper && (
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Wallpaper Blur</span>
            <Toggle checked={isBlurEnabled} onChange={(enabled) => save({ backgroundImage: encodeBackground(localBgValue, enabled ? 1 : 0) })} />
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Transparent UI</span>
          <Toggle checked={glassEnabled} onChange={setGlassEnabled} />
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* ── Mobile bottom sheet — only mounted on mobile so the portal doesn't interfere on desktop ── */}
      {isMobile && (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            overlayClassName="!bg-transparent"
            className={bottomSheetContentClass("max-h-[80dvh] pb-0")}
          >
            <SheetTitle className="sr-only">Theme &amp; appearance</SheetTitle>
            <SheetHandle />
            <SheetMenuScrollArea className="flex-1 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {pickerBody}
            </SheetMenuScrollArea>
          </SheetContent>
        </Sheet>
      )}

      {/* ── Desktop floating panel ── */}
      {!isMobile && open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onOpenChange(false)} />
          <div
            className="fixed z-50 w-[272px] p-4 rounded-2xl bg-card/95 shadow-2xl ring-1 ring-border/60 animate-in zoom-in-95 slide-in-from-top-2 duration-150 overflow-y-auto max-h-[calc(100dvh-5rem)]"
            style={anchor ? { top: anchor.top + 8, right: anchor.right } : { top: 80, right: 32 }}
          >
            {pickerBody}
          </div>
        </>
      )}
    </>
  );
}
