import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();

function copyIfMissing(from: string, to: string) {
  if (!existsSync(to)) {
    copyFileSync(from, to);
    console.log(`Created ${to}`);
  } else {
    console.log(`Already present: ${to}`);
  }
}

mkdirSync(resolve(root, "data/outputs"), { recursive: true });
copyIfMissing(resolve(root, ".env.example"), resolve(root, ".env"));
copyIfMissing(resolve(root, "launchers.example.json"), resolve(root, "launchers.json"));
const config = resolve(root, "config.json");
if (!existsSync(config)) {
  const example = JSON.parse(readFileSync(resolve(root, "config.example.json"), "utf8"));
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  writeFileSync(config, `${JSON.stringify({ ...example, timezone }, null, 2)}\n`);
  console.log(`Created ${config} for ${timezone}`);
}

const iconScript = resolve(root, "scripts/make-icon.mjs");
if (existsSync(iconScript)) {
  spawnSync(process.execPath, [iconScript], { stdio: "inherit" });
}

if (process.platform === "win32") {
  console.log("Windows: run scripts\\install-shortcut.ps1 to add a desktop shortcut.");
}

writeFileSync(resolve(root, "data/.gitkeep"), "", { flag: "a" });
console.log("Ready. Next: npm run build:web, npm run check, npm start");
