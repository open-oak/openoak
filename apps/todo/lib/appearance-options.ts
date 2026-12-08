import { parseBackground } from "./utils";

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

interface ThemeColor {
  value: string;
  label: string;
  lightColor: string;
  darkColor: string;
}

export const THEME_COLORS: ThemeColor[] = [
  { value: "default", label: "Default", lightColor: "", darkColor: "" },
  { value: "blue", label: "Blue", lightColor: "#bfdbfe", darkColor: "#1e3a5f" },
  { value: "purple", label: "Purple", lightColor: "#ddd6fe", darkColor: "#2d2450" },
  { value: "coral", label: "Coral", lightColor: "#fecaca", darkColor: "#452828" },
  { value: "green", label: "Green", lightColor: "#bbf7d0", darkColor: "#1e3525" },
  { value: "gold", label: "Gold", lightColor: "#fde68a", darkColor: "#3d301a" },
];

export const BACKGROUNDS = [
  { id: "wp1", value: "url('/1.webp') center/cover no-repeat", preview: "/1-thumb.webp" },
  { id: "wp2", value: "url('/2.webp') center/cover no-repeat", preview: "/2-thumb.webp" },
  { id: "wp3", value: "url('/3.webp') center/cover no-repeat", preview: "/3-thumb.webp" },
  { id: "wp4", value: "url('/4.webp') center/cover no-repeat", preview: "/4-thumb.webp" },
  { id: "wp5", value: "url('/5.webp') center/cover no-repeat", preview: "/5-thumb.webp" },
  { id: "wp6", value: "url('/6.webp') center/cover no-repeat", preview: "/6-thumb.webp" },
  { id: "wp7", value: "url('/7.webp') center/cover no-repeat", preview: "/7-thumb.webp" },
  { id: "wp8", value: "url('/8.webp') center/cover no-repeat", preview: "/8-thumb.webp" },
  { id: "wp9", value: "url('/9.webp') center/cover no-repeat", preview: "/9-thumb.webp" },
  { id: "wp10", value: "url('/10.webp') center/cover no-repeat", preview: "/10-thumb.webp" },
];

export function isValidAppearancePatch(patch: AppearancePatch): boolean {
  const { themeColor, backgroundImage } = patch;
  if (themeColor !== undefined && !THEME_COLORS.some(({ value }) => value === themeColor)) return false;
  if (backgroundImage == null) return true;
  if (typeof backgroundImage !== "string") return false;
  const { bg, blur } = parseBackground(backgroundImage);
  return BACKGROUNDS.some(({ value }) => value === bg) && (blur === 0 || blur === 1);
}
