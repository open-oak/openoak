import { describe, expect, it } from "vitest";
import { applyAppearancePatch, BACKGROUNDS, isValidAppearancePatch } from "@/lib/appearance-options";
import { encodeBackground } from "@/lib/wallpaper-background";

const backgroundImage = encodeBackground(BACKGROUNDS[0].value, 1);
const defaultSelection = { themeColor: "blue", backgroundImage: null };

describe("appearance picker selection", () => {
  it("keeps the existing theme when selecting wallpaper, and wallpaper when selecting a theme", () => {
    const withWallpaper = applyAppearancePatch(defaultSelection, { backgroundImage });
    expect(withWallpaper).toEqual({ themeColor: "blue", backgroundImage });
    expect(applyAppearancePatch(withWallpaper, { themeColor: "gold" })).toEqual({
      themeColor: "gold",
      backgroundImage,
    });
  });

  it("can remove wallpaper without resetting the theme", () => {
    expect(applyAppearancePatch({ themeColor: "coral", backgroundImage }, { backgroundImage: null }))
      .toEqual({ themeColor: "coral", backgroundImage: null });
  });

  it("accepts a combined preset choice and rejects unsupported values", () => {
    expect(isValidAppearancePatch({ themeColor: "gold", backgroundImage })).toBe(true);
    expect(isValidAppearancePatch({ backgroundImage: null })).toBe(true);
    expect(isValidAppearancePatch({ themeColor: "unknown", backgroundImage })).toBe(false);
    expect(isValidAppearancePatch({ backgroundImage: "red" })).toBe(false);
  });
});
