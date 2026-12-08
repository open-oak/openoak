"use client";

import { AppearancePickerBody } from "../../../../shared/appearance/picker-body";
import type { ColorMode, ThemeId, WallpaperId } from "../../../../shared/appearance/catalogue";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SheetHandle, SheetMenuScrollArea, bottomSheetContentClass } from "@/components/sheet-menu";
import { useIsMobile } from "@/hooks/use-mobile";

export function AppearancePicker({
  theme,
  mode,
  wallpaper,
  wallpaperBlur,
  glass,
  open,
  onOpenChange,
  onThemeChange,
  onModeChange,
  onWallpaperChange,
  onWallpaperBlurChange,
  onGlassChange,
  anchor,
}: {
  theme: ThemeId;
  mode: ColorMode;
  wallpaper: WallpaperId;
  wallpaperBlur: boolean;
  glass: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onThemeChange: (theme: ThemeId) => void;
  onModeChange: (mode: ColorMode) => void;
  onWallpaperChange: (wallpaper: WallpaperId) => void;
  onWallpaperBlurChange: (blur: boolean) => void;
  onGlassChange: (glass: boolean) => void;
  anchor?: { top: number; right: number } | null;
}) {
  const isMobile = useIsMobile();
  const pickerBody = (
    <AppearancePickerBody
      theme={theme}
      mode={mode}
      wallpaper={wallpaper}
      wallpaperBlur={wallpaperBlur}
      glass={glass}
      onThemeChange={onThemeChange}
      onModeChange={onModeChange}
      onWallpaperChange={onWallpaperChange}
      onWallpaperBlurChange={onWallpaperBlurChange}
      onGlassChange={onGlassChange}
    />
  );

  return (
    <>
      {isMobile && (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent side="bottom" showCloseButton={false} overlayClassName="!bg-transparent" className={bottomSheetContentClass("!bg-[var(--solid-card)] max-h-[80dvh] pb-0")}>
            <SheetTitle className="sr-only">Theme &amp; appearance</SheetTitle>
            <SheetHandle />
            <SheetMenuScrollArea className="flex-1 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{pickerBody}</SheetMenuScrollArea>
          </SheetContent>
        </Sheet>
      )}

      {!isMobile && open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => onOpenChange(false)} />
          <div
            className="fixed z-50 max-h-[calc(100dvh-5rem)] w-[272px] overflow-y-auto rounded-2xl bg-[var(--solid-card)] p-4 shadow-2xl ring-1 ring-border/60 animate-in zoom-in-95 slide-in-from-top-2 duration-150"
            style={anchor ? { top: anchor.top + 8, right: anchor.right } : { top: 80, right: 32 }}
          >
            {pickerBody}
          </div>
        </>
      )}
    </>
  );
}
