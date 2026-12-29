import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { isRemote, type OpenRouter } from "./openrouter.ts";
import type { createCast } from "./cast.ts";
import { planJobs } from "./create.ts";
import type { GateDb } from "./db.ts";
import { GateError, okBody } from "./errors.ts";
import { requireUnblocked } from "./http.ts";
import { waitForJob, type JobService } from "./jobs.ts";
import { outputResponse } from "./media.ts";
import { evaluateMode } from "./schedule.ts";
import type { createConfigStore } from "./state.ts";
import { templateCatalog } from "./templates.ts";
import type { EnvConfig, JobRecord, UserRecord } from "./types.ts";
import { checkFrames, inspectImage } from "./images.ts";
import { saveUpload } from "./uploads.ts";

/** The person behind a request, whether they came through an AI app, a script or the website. */
export interface Caller {
  user: UserRecord;
  /** The PC's owner: their jobs skip the gate mode and quotas. */
  owner: boolean;
  /** Set for AI apps and scripts, which came with a token or key instead of the website. */
  viaApp?: boolean;
}

const FINAL = ["completed", "failed", "rejected", "cancelled"];
/** Cloudflare gives up on a reply after 100 seconds. */
const MAX_WAIT_MS = 90_000;
const TICKET_MS = 15 * 60_000;
const MAX_TICKETS_PER_USER = 500;

type Ticket = { userId: string; expires: number } & ({ kind: "upload" } | { kind: "file"; jobId: string; filename: string });

/** Short-lived links, so an AI app can move files with curl without ever holding a key. */
export function createTickets() {
  const tickets = new Map<string, Ticket>();
  return {
    add(ticket: { userId: string } & ({ kind: "upload" } | { kind: "file"; jobId: string; filename: string })): string {
      for (const [id, t] of tickets) if (t.expires < Date.now()) tickets.delete(id);
      // The oldest links make room, and only ever this person's own.
      const own = [...tickets].filter(([, t]) => t.userId === ticket.userId);
      for (const [id] of own.slice(0, Math.max(0, own.length - MAX_TICKETS_PER_USER + 1))) tickets.delete(id);
      const id = randomBytes(24).toString("base64url");
      tickets.set(id, { ...ticket, expires: Date.now() + TICKET_MS });
      return id;
    },
    get(id: string): Ticket {
      const ticket = tickets.get(id);
      if (!ticket || ticket.expires < Date.now()) throw new GateError("UNAUTHORIZED", "This link has expired. Ask for a new one.", 401);
      return ticket;
    },
  };
}

export interface UserApiDeps {
  db: GateDb;
  env: EnvConfig;
  jobs: JobService;
  config: ReturnType<typeof createConfigStore>;
  cast: ReturnType<typeof createCast>;
  tickets: ReturnType<typeof createTickets>;
  cloud: OpenRouter;
}

export async function receiveUpload(c: Context, deps: Pick<UserApiDeps, "db" | "env" | "config">, user: UserRecord): Promise<Response> {
  requireUnblocked(user);
  const max = deps.config.get().limits.maxInputImageBytes;
  if (Number(c.req.header("content-length") || 0) > max) throw new GateError("PAYLOAD_TOO_LARGE", `Image exceeds ${max} bytes`, 413);
  const bytes = Buffer.from(await c.req.arrayBuffer());
  if (bytes.length > max) throw new GateError("PAYLOAD_TOO_LARGE", `Image exceeds ${max} bytes`, 413);
  await checkFrames(bytes);
  requireUnblocked(deps.db.getUser(user.id) ?? user); // it may have changed while the picture was arriving
  return c.json(okBody({ image: saveUpload(deps.env.outputsDir, user.id, bytes, max) }), 201);
}

/** Everything a user can do. Mounted twice: /v1 for tokens and keys, /api/app for the website. */
export function createUserApi(deps: UserApiDeps, identify: (c: Context) => Promise<Caller>) {
  const { db, env, jobs, config, cast, tickets, cloud } = deps;
  const api = new Hono<{ Variables: { caller: Caller } }>();
  api.use("*", async (c, next) => {
    c.set("caller", await identify(c));
    await next();
  });

  const ownJob = (c: Context, id: string): JobRecord => {
    const job = db.getJob(id);
    if (!job || job.userId !== (c.get("caller") as Caller).user.id) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
    return job;
  };
  const submit = (caller: Caller, body: { template?: unknown; params?: unknown; workflow?: unknown }, idem: string | null) => {
    if (body.params && typeof body.params === "object" && !Array.isArray(body.params)) {
      body = {
        ...body,
        params: Object.fromEntries(
          Object.entries(body.params).map(([key, value]) => [key, cast.isRef(value) ? cast.picture(caller.user.id, value).toString("base64") : value]),
        ),
      };
    }
    return jobs.submit(caller.user, body, idem, { owner: caller.owner, paid: maySpend(caller) });
  };
  const maySpend = (caller: Caller) => caller.owner && cloud.connected() && (!caller.viaApp || cloud.appsAllowed());
  const catalog = (c: Context) => templateCatalog(jobs.templates().filter((t) => !isRemote(t.manifest.name) || maySpend(c.get("caller"))));

  api.get("/cloud-models", async (c) => {
    if (!maySpend(c.get("caller"))) throw new GateError("FORBIDDEN", "OpenRouter isn't connected, or is off for AI apps", 403);
    return c.json(okBody({ models: await cloud.models() }));
  });

  api.get("/me", (c) => {
    const { user, owner } = c.get("caller");
    return c.json(
      okBody({
        user: { id: user.id, name: user.name, login: user.login, dailyQuota: user.dailyQuota, rateLimitPerHour: user.rateLimitPerHour, blocked: user.disabled, askFirst: user.askFirst },
        owner,
        gate: evaluateMode(config.get()),
      }),
    );
  });

  api.get("/templates", (c) => c.json(okBody({ templates: catalog(c) })));
  api.get("/templates/:name", (c) => {
    const found = catalog(c).find((t) => t.name === c.req.param("name"));
    if (!found) throw new GateError("TEMPLATE_NOT_FOUND", "Unknown template", 404);
    return c.json(okBody(found));
  });

  api.post("/uploads", (c) => receiveUpload(c, deps, c.get("caller").user));

  api.post("/create", async (c) => {
    const caller = c.get("caller");
    requireUnblocked(caller.user);
    const planned = planJobs(await c.req.json().catch(() => null), cast.list(caller.user.id));
    const made: JobRecord[] = [];
    for (const job of planned) {
      try {
        made.push(submit(caller, job, null));
      } catch (err) {
        if (!made.length) throw err; // a quota can run out halfway through a set, and the first ones still count
        return c.json(okBody({ jobs: made.map((j) => jobs.publicJob(j, true)), stopped: err instanceof Error ? err.message : String(err) }), 201);
      }
    }
    return c.json(okBody({ jobs: made.map((j) => jobs.publicJob(j, true)) }), 201);
  });

  api.get("/jobs", (c) => {
    const list = db.listJobs({ userId: c.get("caller").user.id, limit: 100, newestFirst: c.req.query("newest") === "1" });
    return c.json(okBody({ jobs: list.map((j) => jobs.publicJob(j, c.req.query("params") === "1")) }));
  });

  api.post("/jobs", async (c) => {
    const caller = c.get("caller");
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const idem = c.req.header("idempotency-key") || (typeof body.idempotencyKey === "string" ? body.idempotencyKey : null);
    const existing = idem ? db.getJobByIdempotency(caller.user.id, idem) : null;
    const job = submit(caller, body, idem);
    const wait = c.req.query("wait") === "1" || c.req.query("wait") === "true";
    const finalJob = wait ? await waitForJob(db, job.id, Math.min(Number(c.req.query("timeout_ms") || 60_000), MAX_WAIT_MS)) : job;
    return c.json(
      okBody({ job: jobs.publicJob(finalJob, true), idempotentReplay: Boolean(existing), timedOut: wait ? !FINAL.includes(finalJob.status) : false }),
      existing ? 200 : 201,
    );
  });

  api.get("/jobs/:id", (c) => c.json(okBody({ job: jobs.publicJob(ownJob(c, c.req.param("id")), true) })));
  api.get("/jobs/:id/wait", async (c) => {
    const job = ownJob(c, c.req.param("id"));
    const finalJob = await waitForJob(db, job.id, Math.min(Number(c.req.query("timeout_ms") || 60_000), MAX_WAIT_MS));
    return c.json(okBody({ job: jobs.publicJob(finalJob, true), timedOut: !FINAL.includes(finalJob.status) }));
  });
  api.post("/jobs/:id/cancel", async (c) => c.json(okBody({ job: jobs.publicJob(await jobs.cancel(ownJob(c, c.req.param("id")).id), true) })));
  api.get("/jobs/:id/outputs", (c) => {
    const job = ownJob(c, c.req.param("id"));
    if (job.status !== "completed") throw new GateError("NOT_READY", `Job is ${job.status}`, 409);
    const outputs = jobs.publicJob(job).outputs as Array<{ filename: string }>;
    const userId = c.get("caller").user.id;
    return c.json(okBody({ outputs: outputs.map((o) => ({ ...o, link: `/files/${tickets.add({ userId, kind: "file", jobId: job.id, filename: o.filename })}` })) }));
  });
  api.get("/jobs/:id/outputs/:filename", (c) =>
    outputResponse({ db, outputsDir: env.outputsDir }, ownJob(c, c.req.param("id")).id, c.req.param("filename"), c.req.header("range"), c.req.query("size") === "small"),
  );
  api.post("/upload-link", (c) => {
    requireUnblocked(c.get("caller").user);
    return c.json(okBody({ link: `/files/${tickets.add({ userId: c.get("caller").user.id, kind: "upload" })}` }), 201);
  });

  api.get("/cast", (c) => c.json(okBody({ cast: cast.list(c.get("caller").user.id) })));
  api.post("/cast", async (c) => {
    const { user } = c.get("caller");
    const body = await c.req.json().catch(() => null);
    requireUnblocked(db.getUser(user.id) ?? user);
    return c.json(okBody({ member: cast.add(user.id, body) }), 201);
  });
  api.get("/cast/:id/:index", (c) => {
    const bytes = cast.picture(c.get("caller").user.id, `cast:${c.req.param("id")}/${c.req.param("index")}`);
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": inspectImage(bytes).mime, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
    });
  });
  api.delete("/cast/:id", (c) => {
    cast.remove(c.get("caller").user.id, c.req.param("id"));
    return c.json(okBody({ removed: true }));
  });

  return api;
}
