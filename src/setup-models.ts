// Shows what this PC can run, and gets the models for the tools someone picks.
//   npm run check
//   npm run models -- image video --to PATH_TO_COMFYUI
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statfsSync, statSync } from "node:fs";
import { totalmem } from "node:os";
import { basename, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { loadEnvConfig } from "./config.ts";
import { openDatabase } from "./db.ts";

interface Model { folder: string; bytes: number; license: string; url: string }
interface Tool { title: string; templates: string[]; models: string[]; nodes: string[]; note?: string }

const { tools, models } = JSON.parse(readFileSync(new URL("../models.json", import.meta.url), "utf8")) as { tools: Record<string, Tool>; models: Record<string, Model> };
const env = loadEnvConfig();
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
const file = (model: Model) => basename(new URL(model.url).pathname);
const size = (path: string) => (existsSync(path) ? statSync(path).size : 0);

async function comfy<T>(path: string): Promise<T | null> {
  const res = await fetch(env.comfyUrl + path, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return res?.ok ? ((await res.json()) as T) : null;
}

/** Asks ComfyUI itself, so models kept in other folders count too. */
async function missing(tool: Tool): Promise<string[]> {
  const files = await Promise.all(tool.models.map(async (id) => {
    const listed = await comfy<string[]>(`/models/${models[id].folder}`);
    return listed?.some((name) => basename(name.replaceAll("\\", "/")) === file(models[id])) ? null : id;
  }));
  const nodes = await Promise.all(tool.nodes.map(async (node) => ((await comfy<Record<string, unknown>>(`/object_info/${node}`))?.[node] ? null : `ComfyUI node ${node}`)));
  return [...files, ...nodes].filter((name): name is string => name !== null);
}

async function check() {
  const card = spawnSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"], { encoding: "utf8" });
  console.log(`Graphics card: ${card.status === 0 ? card.stdout.trim() : "no NVIDIA card found"}`);
  console.log(`Memory: ${gb(totalmem())}`);
  const stats = await comfy<{ system: { comfyui_version?: string } }>("/system_stats");
  console.log(`ComfyUI: ${stats ? `running, version ${stats.system.comfyui_version ?? "unknown"}` : `not answering at ${env.comfyUrl}. Start it to see which tools are ready`}`);
  console.log("");
  for (const [id, tool] of Object.entries(tools)) {
    const lacks = stats ? await missing(tool) : tool.models;
    const download = lacks.reduce((sum, name) => sum + (models[name]?.bytes ?? 0), 0);
    console.log(`${id.padEnd(8)} ${stats && !lacks.length ? "ready" : download ? `needs ${gb(download)}` : `needs ${lacks.join(", ") || tool.nodes.join(", ")}`}  ${tool.title}`);
    if (tool.note && (!stats || lacks.length)) console.log(`         ${tool.note}`);
  }
}

async function download(model: Model, folder: string) {
  const target = join(folder, model.folder, file(model));
  if (size(target) === model.bytes) return console.log(`Already here: ${file(model)}`);
  if (existsSync(target)) throw new Error(`${target} has an unexpected size. Move it away, then try again.`);
  mkdirSync(join(folder, model.folder), { recursive: true });
  const part = `${target}.part`;
  const from = size(part);
  if (from < model.bytes) {
    const res = await fetch(model.url, { headers: from ? { range: `bytes=${from}-` } : {} });
    if (!res.ok || !res.body) throw new Error(`${file(model)}: the server answered ${res.status}`);
    const resumed = res.status === 206;
    console.log(`Getting ${file(model)}, ${gb(model.bytes - (resumed ? from : 0))}`);
    let done = resumed ? from : 0;
    let next = Date.now() + 15_000;
    const count = new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, out) {
      done += chunk.byteLength;
      if (Date.now() > next) { console.log(`  ${Math.floor((done / model.bytes) * 100)}%`); next = Date.now() + 15_000; }
      out.enqueue(chunk);
    } });
    await pipeline(Readable.fromWeb(res.body.pipeThrough(count) as never), createWriteStream(part, { flags: resumed ? "a" : "w" })).catch(() => { throw new Error("The download stopped. Run the same command again to continue."); });
  }
  if (size(part) !== model.bytes) throw new Error(`${file(model)} is incomplete. Run the same command again to continue.`);
  renameSync(part, target);
}

/** Switches studio tools on or off to match the models that are there. */
async function match() {
  if (!(await comfy("/system_stats"))) throw new Error(`ComfyUI isn't answering at ${env.comfyUrl}. Start it first.`);
  const db = openDatabase(env.databasePath);
  for (const [id, tool] of Object.entries(tools)) {
    const ready = !(await missing(tool)).length;
    for (const template of tool.templates) db.setTemplateEnabled(template, ready);
    console.log(`${id.padEnd(8)} ${ready ? "on" : "off"}`);
  }
  db.close();
  console.log("If LocalField is running, press Reload from disk under Templates in the dashboard.");
}

async function get(names: string[], to: string) {
  const unknown = names.filter((name) => !tools[name]);
  if (!names.length || unknown.length) throw new Error(`${unknown.length ? `Unknown: ${unknown.join(", ")}. ` : ""}Pick from: ${Object.keys(tools).join(", ")}`);
  const folder = resolve(to, "models");
  if (!to || !existsSync(folder)) throw new Error("Add --to with the path of the ComfyUI folder, the one that holds models.");
  const wanted = [...new Set(names.flatMap((name) => tools[name].models))].map((id) => models[id]);
  const left = wanted.reduce((sum, m) => { const path = join(folder, m.folder, file(m)); return sum + m.bytes - Math.min(m.bytes, size(path) || size(`${path}.part`)); }, 0);
  const { bavail, bsize } = statfsSync(folder);
  console.log(`${gb(left)} to download, ${gb(bavail * bsize)} free`);
  for (const m of wanted) console.log(`  ${file(m)}: ${m.license}`);
  if (left + 5e9 > bavail * bsize) throw new Error("There isn't enough free space.");
  for (const model of wanted) await download(model, folder);
  for (const name of names) if (tools[name].note) console.log(`${name}: ${tools[name].note}`);
  console.log("Done. Restart ComfyUI, then run: npm run models -- match");
}

try {
  const [command, ...rest] = process.argv.slice(2);
  const at = rest.indexOf("--to");
  const to = at === -1 ? "" : (rest.splice(at, 2)[1] ?? "");
  if (command === "get" && rest[0] === "match") await match();
  else if (command === "get") await get(rest, to);
  else await check();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
