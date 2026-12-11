"use client";

import { wallpaperBackground } from "../../../../shared/appearance/catalogue";
import { WallpaperLayers } from "../../../../shared/appearance/wallpaper-layers";

export function Background({ wallpaperImage }: { wallpaperImage?: string }) {
  return (
    <div aria-hidden className="app-wallpaper-backdrop overflow-hidden">
      <WallpaperLayers
        background={wallpaperImage ? wallpaperBackground(wallpaperImage) : null}
        className="absolute inset-0"
      />
    </div>
  );
}
