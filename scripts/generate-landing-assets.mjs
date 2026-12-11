import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const check = process.argv.includes("--check");
const require = createRequire(import.meta.url);
const websites = fileURLToPath(new URL("../websites/", import.meta.url));
const suiteAssets = join(websites, "openoak", "assets");
const standaloneSites = ["opentodo", "openkanbanboard", "openoutline"];
const font = "inter-latin-wght-normal.woff2";

function syncAsset(destination, content) {
  if (check) {
    let current;
    try {
      current = readFileSync(destination);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (!current?.equals(content)) {
      console.error(`${destination} is out of sync. Run npm run generate:sites.`);
      process.exitCode = 1;
    }
    return;
  }

  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, content);
}

const styles = ["landing-base.css", "landing-product.css"].map((file) => [
  file,
  readFileSync(join(suiteAssets, file)),
]);
const fonts = [
  [font, readFileSync(require.resolve(`@fontsource-variable/inter/files/${font}`))],
  ["inter-OFL.txt", readFileSync(require.resolve("@fontsource-variable/inter/LICENSE"))],
];

for (const [file, content] of fonts) syncAsset(join(suiteAssets, file), content);

for (const site of standaloneSites) {
  for (const [file, content] of [...styles, ...fonts]) {
    syncAsset(join(websites, site, "assets", file), content);
  }
}
