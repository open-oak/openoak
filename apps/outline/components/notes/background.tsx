"use client";

import type { AccentColor } from "@/lib/types";
import { wallpaperBackground } from "../../../../shared/appearance/catalogue";
import { WallpaperLayers } from "../../../../shared/appearance/wallpaper-layers";

export function Background({ theme, wallpaperImage }: { theme: AccentColor; wallpaperImage?: string }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <div className="notes-theme-background absolute inset-0" data-theme={theme} />
      <WallpaperLayers
        background={wallpaperImage ? wallpaperBackground(wallpaperImage) : null}
        className="absolute inset-0"
      />
    </div>
  );
}
