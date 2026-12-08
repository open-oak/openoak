import { copyFile, readFile } from "node:fs/promises";
import { WALLPAPERS } from "../shared/appearance/catalogue.ts";

const check = process.argv.includes("--check");
const apps = ["todo", "kanban", "outline"];

for (const { image, thumb, blurred } of WALLPAPERS) {
  for (const path of [image, thumb, blurred]) {
    const source = new URL(`../shared/appearance/wallpapers${path}`, import.meta.url);
    const original = check ? await readFile(source) : null;

    for (const app of apps) {
      const file = new URL(`../apps/${app}/public${path}`, import.meta.url);
      if (original) {
        const copy = await readFile(file).catch((error) => {
          if (error.code !== "ENOENT") throw error;
          return null;
        });
        if (!copy || !original.equals(copy)) {
          console.error(`apps/${app}/public${path} differs from its source. Run npm run generate:wallpapers.`);
          process.exitCode = 1;
        }
      } else {
        await copyFile(source, file);
      }
    }
  }
}

if (!process.exitCode) console.log(check ? "Wallpaper copies match the catalogue." : "Wallpaper copies generated.");
