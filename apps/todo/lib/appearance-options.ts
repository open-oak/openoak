import { THEMES, WALLPAPERS, wallpaperBackground } from "../../../shared/appearance/catalogue";
import { parseBackground } from "./wallpaper-background";

export type AppearancePatch = {
  themeColor?: string;
  backgroundImage?: string | null;
};

export type AppearanceSelection = { themeColor: string; backgroundImage: string | null };

export function applyAppearancePatch(current: AppearanceSelection, patch: AppearancePatch): AppearanceSelection {
  return {
    themeColor: patch.themeColor ?? current.themeColor,
    backgroundImage: patch.backgroundImage === undefined ? current.backgroundImage : patch.backgroundImage,
  };
}

// Keep the CSS strings already stored on lists and in smart-list settings.
export const BACKGROUNDS = WALLPAPERS.map(({ id, image }) => ({ id, value: wallpaperBackground(image) }));

export function isValidAppearancePatch(patch: AppearancePatch): boolean {
  const { themeColor, backgroundImage } = patch;
  if (themeColor !== undefined && !THEMES.some(({ id }) => id === themeColor)) return false;
  if (backgroundImage == null) return true;
  if (typeof backgroundImage !== "string") return false;
  const { bg, blur } = parseBackground(backgroundImage);
  return BACKGROUNDS.some(({ value }) => value === bg) && (blur === 0 || blur === 1);
}
