"use client";

import { useTransition, useOptimistic } from "react";
import { updateAppearance } from "@/app/appearance-actions";
import {
  applyAppearancePatch,
  BACKGROUNDS,
  type AppearancePatch,
  type AppearanceSelection,
} from "@/lib/appearance-options";
import { toast } from "sonner";
import { parseBackground, encodeBackground, getBackgroundWithStaticBlur } from "@/lib/wallpaper-background";
import type { SmartListType } from "@/lib/types";
import { Sheet, SheetContent, SheetTitle } from "@openoak/shared/ui/sheet";
import { SheetHandle, SheetMenuScrollArea, bottomSheetContentClass } from "@/components/sheet-menu";
import { useIsMobile } from "@openoak/shared/chrome/use-mobile";
import { useAppStore } from "@/store/app-store";
import { AppearancePickerBody } from "../../../shared/appearance/picker-body";
import type { WallpaperId } from "../../../shared/appearance/catalogue";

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

  const [selection, selectAppearance] = useOptimistic(
    { themeColor: currentTheme || "default", backgroundImage: currentBg ?? null },
    applyAppearancePatch,
  );
  const { bg: localBgValue, blur } = parseBackground(selection.backgroundImage);
  const isBlurEnabled = blur > 0;
  const hasWallpaper = Boolean(localBgValue) && localBgValue !== "none";
  const selectedWallpaper = BACKGROUNDS.find(({ value }) => value === localBgValue);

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

  const selectWallpaper = (id: WallpaperId) => {
    const background = BACKGROUNDS.find((option) => option.id === id);
    save({ backgroundImage: background ? encodeBackground(background.value, isBlurEnabled ? 1 : 0) : null });
  };

  const pickerBody = (
    <AppearancePickerBody
      theme={selection.themeColor}
      mode={colorMode}
      wallpaper={hasWallpaper ? selectedWallpaper?.id ?? null : "none"}
      wallpaperBlur={isBlurEnabled}
      glass={glassEnabled}
      onThemeChange={(themeColor) => save({ themeColor })}
      onModeChange={setColorMode}
      onWallpaperChange={selectWallpaper}
      onWallpaperBlurChange={(enabled) => save({ backgroundImage: encodeBackground(localBgValue, enabled ? 1 : 0) })}
      onGlassChange={setGlassEnabled}
    />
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
