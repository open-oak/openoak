export const THEMES = [
  { id: "default", label: "Default", light: "var(--background)", dark: "var(--background)" },
  { id: "blue", label: "Blue", light: "#bfdbfe", dark: "#1e3a5f" },
  { id: "purple", label: "Purple", light: "#ddd6fe", dark: "#2d2450" },
  { id: "coral", label: "Coral", light: "#fecaca", dark: "#452828" },
  { id: "green", label: "Green", light: "#bbf7d0", dark: "#1e3525" },
  { id: "gold", label: "Gold", light: "#fde68a", dark: "#3d301a" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS = THEMES.map(({ id }) => id);

const wallpaperNames = {
  "1": "Misty mountains",
  "2": "Palms",
  "3": "Mountain range",
  "4": "Canyon",
  "5": "Ferns",
  "6": "Sunlit hillside",
  "7": "Forest lake",
  "8": "Mountain lake",
  "9": "Foggy mountain",
  "10": "Painted cats",
} as const;

export type WallpaperImageId = keyof typeof wallpaperNames;
export type WallpaperId = "none" | WallpaperImageId;
export type ColorMode = "auto" | "light" | "dark";

export const WALLPAPERS = (Object.keys(wallpaperNames) as WallpaperImageId[]).map((id) => ({
  id,
  label: wallpaperNames[id],
  image: `/${id}.webp`,
  thumb: `/${id}-thumb.webp`,
  blurred: `/${id}-blur50.webp`,
}));

export const WALLPAPER_IDS: WallpaperId[] = ["none", ...WALLPAPERS.map(({ id }) => id)];

export function getWallpaper(id: WallpaperId) {
  return WALLPAPERS.find((wallpaper) => wallpaper.id === id);
}

export function wallpaperBackground(image: string) {
  return `url('${image}') center/cover no-repeat`;
}

export function wallpaperImageUrl(background: string): string | null {
  return background.match(/url\(['"]?([^'")\s]+)['"]?\)/)?.[1] ?? null;
}
