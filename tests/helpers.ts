import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.ts";
import { defaultGateConfig } from "../src/config.ts";
import { createMockComfy } from "../src/comfy.ts";
import { openDatabase, type GateDb } from "../src/db.ts";
import type { OpenRouter } from "../src/openrouter.ts";
import { createJobService, startWorker } from "../src/jobs.ts";
import { createConfigStore } from "../src/state.ts";
import { createLauncher } from "../src/launcher.ts";
import { createLogin, type Login } from "../src/login.ts";
import type { EnvConfig } from "../src/types.ts";

/** Made-up GitHub accounts. */
export const alice = { id: 1001, login: "alice", name: "Alice" };
export const bob = { id: 1002, login: "bob", name: "Bob" };
export const boss = { id: 1000, login: "boss", name: "The Owner" };
const ACCOUNTS = [alice, bob, boss];
export const PUBLIC = "https://studio.example.com";
export const PASSWORD = "test-only-password";

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "localfield-"));
}

export function makeEnv(root: string, overrides: Partial<EnvConfig> = {}): EnvConfig {
  const workflowsDir = join(root, "workflows");
  mkdirSync(workflowsDir, { recursive: true });
  cpSync(join(process.cwd(), "workflows"), workflowsDir, { recursive: true });
  const configPath = join(root, "config.json");
  writeFileSync(configPath, JSON.stringify(defaultGateConfig(), null, 2));
  return {
    host: "127.0.0.1",
    port: 0,
    comfyUrl: "http://127.0.0.1:8188",
    comfyuiPath: "",
    databasePath: ":memory:",
    workflowsDir,
    outputsDir: join(root, "outputs"),
    configPath,
    launchersPath: join(root, "launchers.json"),
    timezone: "Europe/Paris",
    concurrency: 1,
    jobTimeoutMs: 5000,
    discordToken: "",
    discordOwnerId: "",
    discordChannelId: "",
    discordGuildId: "",
    ...overrides,
  };
}

/** Every request comes from a new address, because sign-ins are limited per address. */
let visitors = 0;

export async function startTestGate(options?: {
  env?: Partial<EnvConfig>;
  comfy?: ReturnType<typeof createMockComfy>;
  cloud?: (db: GateDb) => OpenRouter;
}) {
  const root = tempDir();
  const env = makeEnv(root, options?.env);
  mkdirSync(env.outputsDir, { recursive: true });
  const db = openDatabase(":memory:");
  const config = createConfigStore(env.configPath, env.timezone);
  const comfy = options?.comfy ?? createMockComfy();
  const cloud = options?.cloud?.(db);
  const jobs = createJobService({ db, env, getConfig: () => config.get(), comfy, cloud });
  let app: ReturnType<typeof createApp>;
  const server = serve({ fetch: (req, bindings) => app.fetch(req, bindings), hostname: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  env.port = port;
  const lookup = async (name: string) => {
    const found = ACCOUNTS.find((a) => a.login === name.toLowerCase());
    if (!found) throw new Error("no such account");
    return found;
  };
  const login = createLogin(db, { port, lookup });
  await login.ready();
  const launcher = createLauncher({ path: env.launchersPath, env, comfy, db });
  app = createApp({ db, env, comfy, jobs, config, cloud, login, launcher });
  const worker = startWorker({ db, env, comfy, cloud, jobs, cardTaken: () => launcher.holdsCard() !== null });
  return {
    root,
    app,
    env,
    db,
    jobs,
    config,
    comfy,
    port,
    login,
    url: `http://localhost:${port}`,
    /** A request that came in through the tunnel, on the public address. */
    outside: (path: string, init: RequestInit = {}) => {
      const headers = { host: new URL(PUBLIC).host, "cf-ray": "test", "cf-connecting-ip": `198.51.100.${++visitors % 250}`, ...(init.headers as object) };
      return app.request(`${PUBLIC}${path}`, { ...init, headers }, { incoming: { socket: { remoteAddress: "127.0.0.1", remotePort: 5000, remoteFamily: "IPv4" } } });
    },
    async close() {
      await launcher.stopAll();
      worker.stop();
      server.close();
      db.close();
    },
  };
}

type Gate = Awaited<ReturnType<typeof startTestGate>>;
export const cookiesFrom = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");

/** Chooses the password at the PC and returns the headers of the signed-in owner. */
export async function ownerHeaders(gate: { url: string }): Promise<Record<string, string>> {
  await fetch(`${gate.url}/api/app/password`, { method: "POST", body: JSON.stringify({ password: PASSWORD }) });
  const res = await signInWithPassword(gate, PASSWORD);
  return { cookie: cookiesFrom(res), origin: gate.url };
}

export const signInWithPassword = (gate: { url: string }, password: string) =>
  fetch(`${gate.url}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: gate.url }, body: JSON.stringify({ email: "owner@localfield.invalid", password }) });

export const goPublic = (gate: { login: Login }) => gate.login.savePublicSettings({ url: PUBLIC, githubId: "test-client-id", githubSecret: "test-client-secret", owner: boss.login });

/** Signs in on the public address, with a stand-in for GitHub's side of it. */
export async function githubHeaders(gate: Gate, account: { id: number; login: string; name: string }): Promise<Record<string, string>> {
  const start = await gate.outside("/api/auth/sign-in/social", { method: "POST", headers: { "content-type": "application/json", origin: PUBLIC }, body: JSON.stringify({ provider: "github", callbackURL: "/studio" }) });
  const { url } = (await start.json()) as { url: string };
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.startsWith("https://github.com/login/oauth/access_token")) return Response.json({ access_token: "test", token_type: "bearer", scope: "read:user" });
    if (target === "https://api.github.com/user") return Response.json({ ...account, email: null, avatar_url: "" });
    if (target.startsWith("https://api.github.com/")) return Response.json({ message: "Not Found" }, { status: 404 });
    return real(input, init);
  };
  try {
    const state = new URL(url).searchParams.get("state");
    const back = await gate.outside(`/api/auth/callback/github?code=test&state=${state}`, { headers: { cookie: cookiesFrom(start) } });
    if (back.headers.get("location") !== "/studio") throw new Error(`GitHub sign-in ended at ${back.headers.get("location")}`);
    if (back.headers.getSetCookie().some((c) => c.includes("session_token=") && !/HttpOnly/i.test(c) || !/Secure/i.test(c))) throw new Error("A public cookie has to be Secure and HttpOnly");
    return { cookie: cookiesFrom(back), origin: PUBLIC };
  } finally {
    globalThis.fetch = real;
  }
}
