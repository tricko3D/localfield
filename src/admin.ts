import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { GateDb } from "./db.ts";
import { GateError, okBody } from "./errors.ts";
import { doorOf, requireSameOrigin } from "./http.ts";
import type { JobService } from "./jobs.ts";
import type { Launcher } from "./launcher.ts";
import type { Login } from "./login.ts";
import { outputResponse, previewResponse } from "./media.ts";
import type { OpenRouter } from "./openrouter.ts";
import { evaluateMode } from "./schedule.ts";
import type { createConfigStore } from "./state.ts";
import type { ComfyClient, ComfyHealth, EnvConfig, JobRecord, Mode } from "./types.ts";

const jobLimit = z.number().int().nonnegative().optional();
const userLimits = z.object({ dailyQuota: jobLimit, rateLimitPerHour: jobLimit });

function parseUserLimits(body: unknown): z.infer<typeof userLimits> {
  const parsed = userLimits.safeParse(body);
  if (!parsed.success) {
    throw new GateError("VALIDATION_ERROR", "Limits must be whole numbers. 0 means unlimited.", 400);
  }
  return parsed.data;
}

/** The owner's dashboard. Everyone else is refused here, whatever page they came from. */
export function createAdmin(opts: {
  db: GateDb;
  env: EnvConfig;
  comfy: ComfyClient;
  jobs: JobService;
  config: ReturnType<typeof createConfigStore>;
  login: Login;
  cloud: OpenRouter;
  launcher: Launcher;
}) {
  const { login, cloud, launcher } = opts;
  const admin = new Hono();
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const defaults = () => {
    const { limits } = opts.config.get();
    return { dailyQuota: limits.defaultDailyQuota, rateLimitPerHour: limits.defaultRateLimitPerHour };
  };

  admin.use("*", async (c, next) => {
    requireSameOrigin(c);
    const person = await login.person(c.req.raw.headers, doorOf(c, login).origin);
    if (!person) throw new GateError("UNAUTHORIZED", "Sign in first", 401);
    if (!person.owner) throw new GateError("FORBIDDEN", "The dashboard is only for the owner", 403);
    await next();
  });

  const rows = (c: Context, usual: number) => Math.min(Math.max(Math.trunc(Number(c.req.query("rows"))) || usual, 1), 1000);
  const ownerJob = (job: JobRecord) => ({
    ...opts.jobs.publicJob(job, true),
    inputs: opts.db.inputNames(job.id),
    user: opts.db.getUser(job.userId),
  });

  /** ComfyUI can take seconds to answer while it works. After the first answer, the page gets the last one instead of waiting. */
  let lastHealth: ComfyHealth | null = null;
  const comfyHealth = () => {
    const fresh = opts.comfy.health().then((health) => (lastHealth = health));
    return lastHealth ? Promise.race([fresh, sleep(300).then(() => lastHealth!)]) : fresh;
  };

  const requirePc = (c: Context) => {
    if (!doorOf(c, login).pc) throw new GateError("FORBIDDEN", "Change the public address on the PC itself", 403);
  };
  admin.get("/api/public", (c) => c.json(okBody({ ...login.publicSettings(), port: opts.env.port, onPc: doorOf(c, login).pc })));
  admin.put("/api/public", async (c) => {
    requirePc(c);
    const { url, githubId, githubSecret, owner } = await body(c);
    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    await login.savePublicSettings({ url: text(url), githubId: text(githubId), githubSecret: text(githubSecret) || undefined, owner: text(owner) });
    return c.json(okBody(login.publicSettings()));
  });

  admin.get("/api/openrouter", async (c) => {
    if (!cloud.connected()) return c.json(okBody({ connected: false, appsAllowed: cloud.appsAllowed() }));
    // A failed check still has to leave the Disconnect button in reach.
    const account = await cloud.account().then((a) => ({ account: a }), (err: Error) => ({ problem: err.message }));
    return c.json(okBody({ connected: true, appsAllowed: cloud.appsAllowed(), ...account }));
  });
  admin.post("/api/openrouter/start", (c) => {
    // OpenRouter only sends people back to https sites and to this computer.
    const { pc, origin } = doorOf(c, login);
    return c.json(okBody(cloud.startSignIn(origin, pc ? `${origin}/openrouter/callback` : undefined)));
  });
  admin.post("/api/openrouter/finish", async (c) => {
    const { state, code } = (await c.req.json().catch(() => ({}))) as { state?: unknown; code?: unknown };
    await cloud.finishSignIn(String(state), String(code ?? "").trim());
    return c.json(okBody({ connected: true }));
  });
  admin.put("/api/openrouter", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { key?: unknown; appsAllowed?: unknown };
    if (body.key !== undefined) await cloud.useKey(body.key);
    if (typeof body.appsAllowed === "boolean") cloud.allowApps(body.appsAllowed);
    return c.json(okBody({ connected: cloud.connected(), appsAllowed: cloud.appsAllowed() }));
  });
  admin.delete("/api/openrouter", (c) => {
    cloud.disconnect();
    return c.json(okBody({ connected: false }));
  });

  admin.get("/api/programs", async (c) => c.json(okBody({ programs: await launcher.list(), onPc: doorOf(c, login).pc })));
  admin.post("/api/programs/:id/:what{start|stop}", async (c) => {
    await launcher[c.req.param("what") as "start" | "stop"](c.req.param("id"));
    return c.json(okBody({ done: true }));
  });

  admin.get("/api/access", (c) => c.json(okBody({ requests: login.requests(), invites: login.invites() })));
  admin.post("/api/access/:login", async (c) => {
    login.answer(c.req.param("login"), (await body(c)).allow === true, defaults());
    return c.json(okBody({ requests: login.requests() }));
  });
  admin.post("/api/invites", async (c) => {
    const { note } = await body(c);
    return c.json(okBody(login.invite(typeof note === "string" ? note.trim() : "")), 201);
  });
  admin.delete("/api/invites/:id", (c) => {
    login.cancelInvite(c.req.param("id"));
    return c.json(okBody({ removed: true }));
  });
  admin.delete("/api/apps/:id", (c) => {
    login.disconnect(c.req.param("id"));
    return c.json(okBody({ removed: true }));
  });

  admin.get("/api/status", async (c) => {
    const health = await comfyHealth();
    const config = opts.config.get();
    return c.json(
      okBody({
        gate: evaluateMode(config),
        config,
        comfy: health,
        concurrency: opts.env.concurrency,
        cardTakenBy: launcher.holdsCard(),
        waitingPeople: login.requests().length,
        counts: {
          pending: opts.db.countJobs("pending"),
          approved: opts.db.countJobs("approved"),
          running: opts.db.countJobs("running"),
        },
      }),
    );
  });

  admin.get("/api/queue", (c) => {
    const { db } = opts;
    return c.json(
      okBody({
        running: db.listJobs({ status: "running" }).map(ownerJob),
        line: db.listJobs({ status: "approved", limit: rows(c, 50) }).map(ownerJob),
        lineTotal: db.countJobs("approved"),
        waiting: db.waitingByPerson().map(({ userId, ...w }) => ({ ...w, user: db.getUser(userId) })),
      }),
    );
  });
  // One person can have hundreds of jobs waiting, so each person's are loaded and answered on their own.
  admin.get("/api/waiting/:user", (c) => c.json(okBody({ jobs: opts.db.listJobs({ userId: c.req.param("user"), status: "pending", limit: rows(c, 3) }).map(ownerJob) })));
  admin.post("/api/waiting/:user", async (c) => {
    const { approve, sentUntil } = await body(c);
    if (typeof approve !== "boolean" || typeof sentUntil !== "string") throw new GateError("VALIDATION_ERROR", "Say whether to approve, and up to which job", 400);
    // Only what the owner had on screen. Jobs sent since then stay waiting.
    const ids = opts.db.waitingJobs(c.req.param("user"), sentUntil);
    for (const id of ids) approve ? opts.jobs.approve(id) : opts.jobs.reject(id, "Rejected by the owner");
    return c.json(okBody({ answered: ids.length }));
  });

  admin.get("/api/jobs", (c) => {
    const userId = c.req.query("userId") || undefined;
    const jobs = opts.db.listJobs({ userId, status: ["completed", "failed", "rejected", "cancelled"], limit: 200, newestFirst: true }).map(ownerJob);
    return c.json(okBody({ jobs }));
  });

  admin.post("/api/jobs/:id/approve", (c) => c.json(okBody({ job: opts.jobs.publicJob(opts.jobs.approve(c.req.param("id")), true) })));
  admin.post("/api/jobs/:id/reject", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
    return c.json(okBody({ job: opts.jobs.publicJob(opts.jobs.reject(c.req.param("id"), body.reason || "Rejected"), true) }));
  });
  admin.post("/api/jobs/:id/cancel", async (c) =>
    c.json(okBody({ job: opts.jobs.publicJob(await opts.jobs.cancel(c.req.param("id")), true) })),
  );
  admin.post("/api/jobs/reorder", async (c) => {
    const body = (await c.req.json()) as { ids: string[] };
    opts.jobs.reorder(body.ids || []);
    return c.json(okBody({ reordered: true }));
  });

  admin.get("/api/jobs/:id/outputs/:filename", (c) => {
    const job = opts.db.getJob(c.req.param("id"));
    if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
    return outputResponse(
      { db: opts.db, outputsDir: opts.env.outputsDir },
      job.id,
      c.req.param("filename"),
      c.req.header("range"),
      c.req.query("size") === "small",
    );
  });

  admin.get("/api/jobs/:id/inputs/:name", (c) => {
    const { id, name } = c.req.param();
    const image = new Map(Object.entries(opts.db.inputPictures(id))).get(name);
    if (!image) throw new GateError("JOB_NOT_FOUND", "Input picture not found", 404);
    if (c.req.query("size") === "small") return previewResponse(Buffer.from(image.bytes), join(opts.env.outputsDir, id), `input-${name}`);
    return new Response(Buffer.from(image.bytes), {
      headers: {
        "content-type": image.mime,
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
      },
    });
  });

  admin.post("/api/mode", async (c) => {
    const body = (await c.req.json()) as { override: Mode | null };
    const config = opts.config.setOverride(body.override ?? null);
    return c.json(okBody({ config, gate: evaluateMode(config) }));
  });

  admin.put("/api/schedule", async (c) => {
    const body = await c.req.json();
    const config = opts.config.replace(body);
    return c.json(okBody({ config, gate: evaluateMode(config) }));
  });

  admin.get("/api/users", (c) => {
    const users = opts.db.listUsers().map((u) => ({ ...u, apps: login.apps(u.id), owner: login.isOwner(u.id) }));
    return c.json(okBody({ users }));
  });

  admin.patch("/api/users/:id", async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    const user = opts.db.updateUser(c.req.param("id"), {
      name: typeof body.name === "string" ? body.name : undefined,
      discordId: body.discordId === undefined ? undefined : (body.discordId as string | null),
      ...parseUserLimits(body),
      maxResolution: body.maxResolution === undefined ? undefined : (body.maxResolution as number | null),
      disabled: typeof body.disabled === "boolean" ? body.disabled : undefined,
      askFirst: typeof body.askFirst === "boolean" ? body.askFirst : undefined,
    });
    return c.json(okBody({ user }));
  });

  admin.get("/api/templates", (c) => {
    const templates = opts.jobs.templates().map((t) => ({
      name: t.manifest.name,
      title: t.manifest.title,
      description: t.manifest.description,
      enabled: t.enabled,
      params: t.manifest.params,
    }));
    return c.json(okBody({ templates }));
  });

  admin.post("/api/templates/:name/enabled", async (c) => {
    const body = (await c.req.json()) as { enabled: boolean };
    opts.db.setTemplateEnabled(c.req.param("name"), Boolean(body.enabled));
    opts.jobs.reloadTemplates();
    return c.json(okBody({ name: c.req.param("name"), enabled: Boolean(body.enabled) }));
  });

  admin.post("/api/templates/reload", (c) => {
    opts.jobs.reloadTemplates();
    return c.json(okBody({ reloaded: true }));
  });

  admin.get("/api/logs", (c) => {
    const logs = opts.db.listLogs({
      userId: c.req.query("userId") || undefined,
      jobId: c.req.query("jobId") || undefined,
      limit: 200,
    }).map((log) => ({
      ...log,
      userName: opts.db.getUser(log.userId)?.name ?? log.userId,
    }));
    return c.json(okBody({ logs }));
  });

  admin.get("/api/health", async (c) => c.json(okBody({ comfy: await opts.comfy.health() })));

  return admin;
}
