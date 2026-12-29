import { mkdirSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadEnvConfig } from "./config.ts";
import { createComfyClient } from "./comfy.ts";
import { openDatabase } from "./db.ts";
import { createOpenRouter } from "./openrouter.ts";
import { createDiscordBridge } from "./discord.ts";
import { createLauncher } from "./launcher.ts";
import { createJobService, requeueInterruptedJobs, startWorker } from "./jobs.ts";
import { createConfigStore } from "./state.ts";

process.title = "LocalField (close this window to stop it)";
const env = loadEnvConfig();
mkdirSync(env.outputsDir, { recursive: true });

const db = openDatabase(env.databasePath);
const config = createConfigStore(env.configPath, env.timezone);
const comfy = createComfyClient(env.comfyUrl);
const cloud = createOpenRouter(db);

let discord: ReturnType<typeof createDiscordBridge> = null;

const jobs = createJobService({
  db,
  env,
  getConfig: () => config.get(),
  comfy,
  cloud,
  onPending: (job, user) => {
    void discord?.notifyPending(job, user);
  },
  onStatus: (job, user) => {
    void discord?.notifyStatus(job, user);
  },
});

discord = createDiscordBridge({
  env,
  db,
  jobs,
  getConfig: () => config.get(),
  setOverride: (mode) => {
    config.setOverride(mode);
  },
});

const launcher = createLauncher({ path: env.launchersPath, env, comfy, db });
const app = createApp({ db, env, comfy, jobs, config, cloud, launcher });
let worker: ReturnType<typeof startWorker> | null = null;

function startWorkerOnce() {
  if (worker) return;
  const requeued = requeueInterruptedJobs(db);
  if (requeued) console.log(`Queued ${requeued} interrupted job(s) again`);
  worker = startWorker({
    db,
    env,
    comfy,
    cloud,
    jobs,
    cardTaken: () => launcher.holdsCard() !== null,
    onStatus: (job, user) => {
      void discord?.notifyStatus(job, user);
    },
  });
}

// HOST may list several addresses. Requests that did not come through this PC are refused either way.
function listen(hostname: string) {
  const server = serve({ fetch: app.fetch, hostname, port: env.port }, (info) => {
    console.log(`LocalField listening on http://${info.address}:${info.port}`);
    startWorkerOnce();
  });
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (hostname === "::1") return console.warn("localhost may open slowly on this PC:", err.message);
    if (err.code !== "EADDRNOTAVAIL") throw err;
    console.warn(`${hostname} is not available yet, retrying in 10s`);
    setTimeout(() => servers.push(listen(hostname)), 10_000);
  });
  return server;
}

const servers: ReturnType<typeof serve>[] = [];
const hosts = env.host.split(",").map((h) => h.trim()).filter(Boolean);
// Windows tries "localhost" as ::1 first, and waits before it tries 127.0.0.1.
if (hosts.includes("127.0.0.1") && !hosts.includes("::1")) hosts.push("::1");
for (const hostname of hosts) {
  servers.push(listen(hostname));
}
console.log(`Studio: http://localhost:${env.port}/studio`);
console.log(`Dashboard: http://localhost:${env.port}/admin`);
console.log(`OpenAPI: http://localhost:${env.port}/openapi.json`);

if (discord) {
  discord.start().catch((err) => console.error("Discord bot failed to start", err));
} else {
  console.log("Discord bot disabled (no DISCORD_TOKEN / DISCORD_OWNER_ID).");
}

async function shutdown() {
  await launcher.stopAll();
  worker?.stop();
  void discord?.stop();
  for (const server of servers) server.close();
  db.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGHUP", shutdown); // the window was closed
