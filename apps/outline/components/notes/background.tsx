"use client";

import { wallpaperBackground } from "../../../../shared/appearance/catalogue";
import { WallpaperLayers } from "../../../../shared/appearance/wallpaper-layers";

export function Background({ wallpaperImage }: { wallpaperImage?: string }) {
  if (!wallpaperImage) return null;

  return (
    <div aria-hidden className="app-wallpaper-backdrop overflow-hidden">
      <WallpaperLayers
        background={wallpaperBackground(wallpaperImage)}
        className="absolute inset-0"
      />
    </div>
  );
}
