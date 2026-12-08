import { getWallpaper, WALLPAPERS, type WallpaperId as WallpaperChoice } from "../../../shared/appearance/catalogue.ts";
import type { WallpaperId } from "./types.ts";

export function toStoredWallpaper(choice: WallpaperChoice): WallpaperId {
  return choice === "none" ? choice : `wp${choice}`;
}

export function toWallpaperChoice(stored: string): WallpaperChoice {
  return WALLPAPERS.find(({ id }) => toStoredWallpaper(id) === stored)?.id ?? "none";
}

export function getWallpaperImage(stored: WallpaperId, blurred: boolean) {
  const wallpaper = getWallpaper(toWallpaperChoice(stored));
  return blurred ? wallpaper?.blurred : wallpaper?.image;
}
