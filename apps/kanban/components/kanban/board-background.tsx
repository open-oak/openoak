"use client";

import type { BoardAppearance } from "@/lib/kanban-data";
import { getWallpaper, wallpaperBackground } from "../../../../shared/appearance/catalogue";
import { WallpaperLayers } from "../../../../shared/appearance/wallpaper-layers";

export function BoardBackground({ theme, wallpaper, wallpaperBlur }: BoardAppearance) {
  const option = getWallpaper(wallpaper);
  const image = wallpaperBlur ? option?.blurred : option?.image;

  return (
    <div className={theme === "default" ? "app-wallpaper-backdrop persistent-background" : "app-wallpaper-backdrop persistent-background dark:theme-backdrop-dark"} data-theme={theme === "default" ? undefined : theme}>
      <WallpaperLayers
        background={image ? wallpaperBackground(image) : null}
        className="absolute inset-0 z-[1]"
      />
    </div>
  );
}
