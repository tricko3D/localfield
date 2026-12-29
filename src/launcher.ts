// Starts and stops model programs that don't live in ComfyUI, such as a language model server.
// What can be started is only ever read from launchers.json on this PC and from model files found
// here. A web request can name one of them, never a command.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import type { GateDb } from "./db.ts";
import { GateError } from "./errors.ts";
import { isRemote } from "./openrouter.ts";
import type { ComfyClient, EnvConfig } from "./types.ts";

const programSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/, "ids use small letters, numbers and dashes"),
  name: z.string().min(1),
  about: z.string().default(""),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  cwd: z.string().optional(),
  env: z.record(z.string(), z.string()).default({}),
  /** An address on this PC that answers once the program is ready. */
  health: z.url().optional(),
  /** A page on this PC to open once it runs. */
  open: z.url().optional(),
  /** Needs the graphics card for itself, so studio jobs wait while it runs. */
  gpu: z.boolean().default(true),
});
const fileSchema = z.object({
  /** Folders to look through for .gguf language models. They run in llama.cpp's llama-server. */
  modelFolders: z.array(z.string()).default([]),
  llamaServer: z.string().default("llama-server"),
  llamaPort: z.number().int().min(1024).max(65535).default(8081),
  programs: z.array(programSchema).default([]),
});
export type Program = z.infer<typeof programSchema>;
type State = "off" | "starting" | "running" | "elsewhere" | "failed";
interface Run { child: ChildProcess; log: string; state: "starting" | "running" | "failed"; stopping: boolean; gone: Promise<void> }

const LOG_SIZE = 6000;
const home = (path: string) => (path.startsWith("~") ? join(homedir(), path.slice(1)) : resolve(path));

function findModels(folder: string, depth = 6): string[] {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return depth ? findModels(path, depth - 1) : [];
    return entry.name.toLowerCase().endsWith(".gguf") ? [path] : [];
  });
}

/** One entry for each language model. Later parts of a split model and picture add-ons are not models of their own. */
function languageModels(file: z.infer<typeof fileSchema>): Program[] {
  const address = `http://127.0.0.1:${file.llamaPort}`;
  return file.modelFolders.flatMap((folder) => findModels(home(folder))).filter((path) => {
    const part = /-(\d+)-of-\d+\.gguf$/i.exec(path);
    return !/^mmproj/i.test(basename(path)) && (!part || Number(part[1]) === 1);
  }).map((path) => {
    const pictures = readdirSync(dirname(path)).find((name) => /^mmproj.*\.gguf$/i.test(name));
    return {
      id: `gguf-${createHash("sha256").update(path).digest("hex").slice(0, 12)}`,
      name: basename(path).replace(/\.gguf$/i, "").replaceAll("_", " "),
      about: `Language model, ${(statSync(path).size / 1e9).toFixed(1)} GB${pictures ? ", also reads pictures" : ""}`,
      command: file.llamaServer,
      args: ["-m", path, ...(pictures ? ["--mmproj", join(dirname(path), pictures)] : []), "--host", "127.0.0.1", "--port", String(file.llamaPort)],
      env: {},
      health: `${address}/health`,
      open: address,
      gpu: true,
    };
  });
}

async function answers(url: string | undefined): Promise<boolean> {
  if (!url) return false;
  const res = await fetch(url, { signal: AbortSignal.timeout(1500) }).catch(() => null);
  void res?.body?.cancel();
  return Boolean(res?.ok);
}

export function createLauncher({ path, env, comfy, db }: { path: string; env: Pick<EnvConfig, "comfyUrl" | "comfyuiPath">; comfy: ComfyClient; db: GateDb }) {
  const runs = new Map<string, Run>();

  function programs(): Program[] {
    let file;
    try {
      file = fileSchema.parse(existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});
    } catch (err) {
      const why = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(". ") : (err as Error).message;
      throw new GateError("VALIDATION_ERROR", `launchers.json has a mistake. ${why}`, 400);
    }
    const comfyui: Program[] = env.comfyuiPath
      ? [{ id: "comfyui", name: "ComfyUI", about: "Runs every tool in the studio", command: env.comfyuiPath, args: [], cwd: dirname(env.comfyuiPath), env: {}, health: `${env.comfyUrl}/system_stats`, open: env.comfyUrl, gpu: false }]
      : [];
    return [...comfyui, ...file.programs, ...languageModels(file)];
  }

  const find = (id: string): Program => {
    const program = programs().find((p) => p.id === id);
    if (!program) throw new GateError("VALIDATION_ERROR", "This program isn't on the list any more", 404);
    return program;
  };
  const alive = (run: Run | undefined): run is Run => run !== undefined && run.state !== "failed";

  async function stateOf(program: Program): Promise<State> {
    const run = runs.get(program.id);
    if (run?.state === "starting" && (await answers(program.health))) run.state = "running";
    if (run) return run.state;
    // Two language models share an address, so an answer there may come from the other one.
    const shared = [...runs].some(([id, other]) => alive(other) && programs().find((p) => p.id === id)?.health === program.health);
    return !shared && (await answers(program.health)) ? "elsewhere" : "off";
  }

  async function stop(id: string): Promise<void> {
    const run = runs.get(id);
    if (!alive(run)) throw new GateError("CONFLICT", "LocalField didn't start this, so it can't stop it. Close it on the PC.", 409);
    run.stopping = true;
    const pid = run.child.pid;
    if (pid) {
      // A start file or a model server can have children of its own, so all of them have to go.
      if (process.platform === "win32") await new Promise((done) => execFile("taskkill", ["/PID", String(pid), "/T", "/F"], done));
      else process.kill(-pid, "SIGTERM");
    }
    await run.gone;
    runs.delete(id);
  }

  let starting = false;
  /** Set before the card is checked, so no studio job slips in between. */
  let reservedFor: string | null = null;
  async function start(id: string): Promise<void> {
    if (starting) throw new GateError("CONFLICT", "Something else is starting. Try again in a moment.", 409);
    starting = true;
    try {
      const program = find(id);
      if (!["off", "failed"].includes(await stateOf(program))) throw new GateError("CONFLICT", `${program.name} is already running`, 409);
      if (program.gpu) {
        reservedFor = program.name;
        const working = db.listJobs({ status: "running" }).some((job) => !isRemote(job.template));
        if (working || (await comfy.health()).queueRunning) throw new GateError("CONFLICT", "ComfyUI is using the graphics card. Try again when its job is done.", 409);
        const all = programs();
        for (const [other, run] of runs) if (alive(run) && all.find((p) => p.id === other)?.gpu !== false) await stop(other);
        if (await answers(program.health)) throw new GateError("CONFLICT", `Something else already answers at ${program.health}`, 409);
        await comfy.free();
      }
      launch(program);
    } finally {
      starting = false;
      reservedFor = null;
    }
  }

  function launch(program: Program) {
    const script = process.platform === "win32" && /\.(bat|cmd)$/i.test(program.command);
    // Windows runs .bat files through its shell only. The line comes from this PC's own files.
    const child = spawn(script ? `"${program.command}"` : program.command, program.args, {
      cwd: program.cwd ? home(program.cwd) : undefined,
      env: { ...process.env, ...program.env },
      stdio: ["ignore", "pipe", "pipe"],
      shell: script,
      detached: process.platform !== "win32",
    });
    let left = () => {};
    const run: Run = { child, log: "", state: program.health ? "starting" : "running", stopping: false, gone: new Promise((done) => { left = done; }) };
    const note = (text: string) => { run.log = (run.log + text).slice(-LOG_SIZE); };
    child.stdout.on("data", (chunk: Buffer) => note(chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => note(chunk.toString()));
    child.on("error", (err: NodeJS.ErrnoException) => {
      note(err.code === "ENOENT" ? `${program.command} wasn't found on this PC` : err.message);
      run.state = "failed";
      left();
    });
    child.on("exit", (code) => {
      if (!run.stopping) note(`\nIt ended by itself with code ${code}`);
      run.state = "failed";
      left();
    });
    runs.set(program.id, run);
  }

  return {
    async list() {
      return Promise.all(programs().map(async (program) => {
        const state = await stateOf(program);
        const { id, name, about, open, gpu } = program;
        return { id, name, about, gpu, state, open: state === "running" || state === "elsewhere" ? open : undefined, log: runs.get(id)?.log ?? "" };
      }));
    },
    start,
    stop,
    /** The name of the program that has the graphics card now. Studio jobs wait for it. */
    holdsCard(): string | null {
      if (reservedFor) return reservedFor;
      const all = [...runs].filter(([, run]) => alive(run)).map(([id]) => id);
      return all.length ? (programs().find((p) => p.gpu && all.includes(p.id))?.name ?? null) : null;
    },
    async stopAll() {
      await Promise.all([...runs].filter(([, run]) => alive(run)).map(([id]) => stop(id)));
    },
  };
}
export type Launcher = ReturnType<typeof createLauncher>;
