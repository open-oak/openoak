"use client";

import { AppearancePickerBody } from "../../../../shared/appearance/picker-body";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SheetHandle, SheetMenuScrollArea, bottomSheetContentClass } from "@/components/sheet-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { toStoredWallpaper, toWallpaperChoice } from "@/lib/appearance-options";
import type { NotesSettings } from "@/lib/types";

export function AppearancePicker({
  settings,
  open,
  onOpenChange,
  onPatch,
  anchor,
}: {
  settings: NotesSettings;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPatch: (patch: Partial<NotesSettings>) => void;
  anchor?: { top: number; right: number } | null;
}) {
  const isMobile = useIsMobile();
  const pickerBody = (
    <>
      <p className="mb-4 text-xs text-muted-foreground">Applies to all notes</p>
      <AppearancePickerBody
        theme={settings.accentColor}
        mode={settings.colorMode}
        wallpaper={toWallpaperChoice(settings.wallpaper)}
        wallpaperBlur={settings.wallpaperBlur}
        glass={settings.glassEnabled}
        onThemeChange={(accentColor) => onPatch({ accentColor })}
        onModeChange={(colorMode) => onPatch({ colorMode })}
        onWallpaperChange={(choice) => onPatch({ wallpaper: toStoredWallpaper(choice) })}
        onWallpaperBlurChange={(wallpaperBlur) => onPatch({ wallpaperBlur })}
        onGlassChange={(glassEnabled) => onPatch({ glassEnabled })}
      />
    </>
  );

  return (
    <>
      {isMobile && (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent side="bottom" showCloseButton={false} overlayClassName="!bg-transparent" className={bottomSheetContentClass("!bg-[var(--notes-panel-solid)] max-h-[80dvh] pb-0")}>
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
            className="fixed z-50 max-h-[calc(100dvh-5rem)] w-[272px] overflow-y-auto rounded-2xl bg-[var(--notes-panel-solid)] p-4 shadow-2xl ring-1 ring-border/60 animate-in zoom-in-95 slide-in-from-top-2 duration-150"
            style={anchor ? { top: anchor.top + 8, right: anchor.right } : { top: 80, right: 32 }}
          >
            {pickerBody}
          </div>
        </>
      )}
    </>
  );
}
