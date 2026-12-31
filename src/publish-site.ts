import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { RUN_FIRST } from "../edge/worker.ts";
import { loadEnvConfig } from "./config.ts";
import { openDatabase } from "./db.ts";
import { PAGE_HEADERS } from "./page-headers.ts";
import { listSkills, readSkillFile, skillCards } from "./skills.ts";
import { llmsTxt } from "./web.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WEB = join(ROOT, "web", "dist");
export const WRANGLER = "wrangler@4.177.0";

const rule = (path: string, headers: Record<string, string>) => [path, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join("\n");

/** Writes the public files and Cloudflare's settings into `out`. Returns the path of the settings. */
export function buildSite(origin: string, out = join(ROOT, "edge", "dist")): string {
  if (!existsSync(join(WEB, "index.html"))) throw new Error("The website isn't built yet. Run: npm run build:web");
  const files = join(out, "public");
  rmSync(files, { recursive: true, force: true });
  const write = (name: string, text: string) => {
    mkdirSync(dirname(join(files, name)), { recursive: true });
    writeFileSync(join(files, name), text);
  };

  cpSync(WEB, files, { recursive: true });
  write("index.html", readFileSync(join(WEB, "index.html"), "utf8").replaceAll("{{origin}}", origin));
  cpSync(join(ROOT, "assets", "icon.ico"), join(files, "favicon.ico"));
  write("llms.txt", llmsTxt(origin));
  write("skills/index.json", JSON.stringify(skillCards()));
  for (const { name, files: parts } of listSkills()) for (const file of parts) write(`skills/${name}/${file}`, readSkillFile(name, file));

  const text = { "content-type": "text/plain; charset=utf-8" };
  write("_headers", `${[
    rule("/*", { "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff" }),
    rule("/index.html", { "content-security-policy": PAGE_HEADERS["content-security-policy"], "x-frame-options": "DENY" }),
    rule("/assets/*", { "cache-control": "public, max-age=31536000, immutable" }),
    rule("/skills/*.md", text),
    rule("/skills/*.py", text),
    rule("/llms.txt", text),
  ].join("\n\n")}\n`);

  const settings = join(out, "wrangler.json");
  writeFileSync(settings, JSON.stringify({
    name: "localfield",
    main: "../worker.ts",
    compatibility_date: "2026-12-01",
    routes: [`${new URL(origin).host}/*`],
    // Only the real address may reach the PC.
    workers_dev: false,
    preview_urls: false,
    assets: { directory: "public", binding: "ASSETS", html_handling: "none", run_worker_first: RUN_FIRST },
  }, null, 2));
  return settings;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const db = openDatabase(loadEnvConfig().databasePath);
  const origin = db.getSetting("public.url");
  db.close();
  if (!origin) throw new Error("Set the public address in the dashboard first");
  const settings = buildSite(origin);
  console.log(`Publishing the home page and skills to ${origin}`);
  // One string, because Windows can only start npx through its shell. Nothing in it comes from outside.
  const { status } = spawnSync(`npx --yes ${WRANGLER} deploy --config "${settings}"`, { stdio: "inherit", shell: true, cwd: ROOT });
  process.exitCode = status ?? 1;
}
