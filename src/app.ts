import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createAdmin } from "./admin.ts";
import { createCast } from "./cast.ts";
import type { GateDb } from "./db.ts";
import { GateError, okBody } from "./errors.ts";
import { doorOf, handleError, keyUser } from "./http.ts";
import type { JobService } from "./jobs.ts";
import { createLauncher, type Launcher } from "./launcher.ts";
import { createLogin, type Login } from "./login.ts";
import { handleMcp } from "./mcp/http.ts";
import { outputResponse } from "./media.ts";
import { openApiSpec } from "./openapi.ts";
import { createOpenRouter, type OpenRouter } from "./openrouter.ts";
import { listSkills, skillCards, readSkillFile } from "./skills.ts";
import type { createConfigStore } from "./state.ts";
import type { ComfyClient, EnvConfig } from "./types.ts";
import { createTickets, createUserApi, receiveUpload, type Caller } from "./user-api.ts";
import { asset, createSiteApi, llmsTxt, page, shareImage, siteCaller } from "./web.ts";

const PAGES = ["/", "/about", "/skills", "/studio", "/create", "/create/*", "/apps", "/characters", "/connect", "/sign-in", "/allow", "/invite/:token", "/admin", "/admin/*"];
const ICON = fileURLToPath(new URL("../assets/icon.ico", import.meta.url));

const tooBig = () => {
  throw new GateError("PAYLOAD_TOO_LARGE", "That request is too large", 413);
};

export function createApp(opts: {
  db: GateDb;
  env: EnvConfig;
  comfy: ComfyClient;
  jobs: JobService;
  config: ReturnType<typeof createConfigStore>;
  cloud?: OpenRouter;
  launcher?: Launcher;
  login?: Login;
}) {
  const login = opts.login ?? createLogin(opts.db, { port: opts.env.port, ownerLogin: opts.env.ownerLogin });
  const cloud = opts.cloud ?? createOpenRouter(opts.db);
  const cast = createCast(opts.db, opts.env.outputsDir);
  const tickets = createTickets();
  const api = { ...opts, cast, tickets, cloud };
  const app = new Hono();
  app.onError(handleError);

  app.use("*", async (c, next) => {
    const { pc, origin } = doorOf(c, login);
    // The tunnel also carries plain http. Cloudflare says which one the visitor used.
    if (!pc && c.req.header("x-forwarded-proto") === "http") {
      const { pathname, search } = new URL(c.req.url);
      return c.redirect(`${origin}${pathname}${search}`, 308);
    }
    await next();
    if (!pc) c.header("strict-transport-security", "max-age=31536000");
    // Nothing is kept by Cloudflare or a browser unless a route says so.
    if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
  });
  app.use("/api/auth/*", bodyLimit({ maxSize: 64 * 1024, onError: tooBig }));
  app.use("*", bodyLimit({ maxSize: 32 * 1024 * 1024, onError: tooBig }));

  app.get("/health", (c) => c.json(okBody({ service: "localfield", status: "up" })));
  app.get("/favicon.ico", () => new Response(new Uint8Array(readFileSync(ICON)), { headers: { "content-type": "image/x-icon", "cache-control": "public, max-age=86400" } }));
  app.get("/openapi.json", (c) => c.json(openApiSpec(doorOf(c, login).origin)));

  // Pages. Each one asks the site API who is looking, so the files themselves hold nothing private.
  for (const path of PAGES) {
    app.get(path, async (c, next) => {
      if (c.req.path.startsWith("/admin/api")) return next();
      const { pc, origin } = doorOf(c, login);
      const url = new URL(c.req.url);
      // The sign-in cookie belongs to one name, so the PC always uses "localhost".
      if (pc && url.hostname !== "localhost") return c.redirect(`${origin}${url.pathname}${url.search}`);
      return page(origin);
    });
  }
  app.get("/assets/:name", (c) => asset(c.req.param("name"), c.req.header("range")));
  app.get("/share.jpg", shareImage);

  // Public guides, for people and their agents.
  app.get("/llms.txt", (c) => c.text(llmsTxt(doorOf(c, login).origin)));
  app.get("/skills/index.json", (c) => c.json(skillCards()));
  app.get("/skills/:name/:file", (c) => {
    const { name, file } = c.req.param();
    if (!listSkills().some((s) => s.name === name && s.files.includes(file))) return c.notFound();
    return c.text(readSkillFile(name, file));
  });

  // Sign-in, for browsers and for AI apps.
  app.on(["GET", "POST"], "/api/auth/*", (c) => login.handle(c.req.raw, doorOf(c, login).origin));
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    app.get(path, (c) => c.json(login.resource(doorOf(c, login).origin)));
  }
  for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/api/auth", "/api/auth/.well-known/oauth-authorization-server"]) {
    app.get(path, (c) => login.metadata(c.req.raw, doorOf(c, login).origin));
  }

  app.route("/api/app", createSiteApi({ ...opts, login, jobTemplates: () => opts.jobs.templates() }));
  app.route("/api/app", createUserApi(api, (c) => siteCaller(c, login)));

  const tokenCaller = async (c: Context): Promise<Caller> => {
    const { pc, origin } = doorOf(c, login);
    const user = (await login.appPerson(c.req.header("authorization"), origin))?.user ?? (pc ? keyUser(c, opts.db) : null);
    if (!user) {
      c.header("www-authenticate", login.challenge(origin));
      throw new GateError("UNAUTHORIZED", "LocalField is invite-only. Connect this app again to sign in.", 401);
    }
    return { user, owner: login.isOwner(user.id), viaApp: true };
  };
  app.route("/v1", createUserApi(api, tokenCaller));

  // MCP tools use the same API. This copy isn't reachable from outside: it is told who is calling.
  const inside = new Hono<{ Bindings: { caller: Caller } }>();
  inside.onError(handleError);
  inside.route("/v1", createUserApi(api, async (c) => (c.env as { caller: Caller }).caller));
  app.all("/mcp", async (c) => {
    const caller = await tokenCaller(c);
    if (c.req.method !== "POST") return c.body(null, 405, { allow: "POST" });
    const call = async (path: string, init: RequestInit = {}) =>
      inside.request(path, { ...init, headers: { "content-type": "application/json", ...(init.headers as object) } }, { caller });
    return handleMcp(c.req.raw, call, doorOf(c, login).origin, caller.owner && cloud.connected() && cloud.appsAllowed());
  });

  // Short-lived links from an MCP tool. The link itself is the permission.
  app.get("/files/:ticket", (c) => {
    const ticket = tickets.get(c.req.param("ticket"));
    if (ticket.kind === "upload") return page(doorOf(c, login).origin);
    return outputResponse({ db: opts.db, outputsDir: opts.env.outputsDir }, ticket.jobId, ticket.filename, c.req.header("range"));
  });
  app.post("/files/:ticket", (c) => {
    const ticket = tickets.get(c.req.param("ticket"));
    const user = opts.db.getUser(ticket.userId);
    if (ticket.kind !== "upload" || !user) throw new GateError("VALIDATION_ERROR", "This link only downloads", 400);
    return receiveUpload(c, api, user);
  });

  // The browser comes back from OpenRouter without the sign-in cookie. The one-time state,
  // which only the signed-in owner can start, stands in for it.
  app.get("/openrouter/callback", async (c) => {
    if (!doorOf(c, login).pc) throw new GateError("FORBIDDEN", "This isn't available here", 403);
    const { state = "", code = "" } = c.req.query();
    const result = await cloud.finishSignIn(state, code).then((back) => `${back}/admin/openrouter`, (err: Error) => `/admin/openrouter?problem=${encodeURIComponent(err.message)}`);
    return c.redirect(result);
  });

  app.route("/admin", createAdmin({ ...opts, login, cloud, launcher: opts.launcher ?? createLauncher({ path: opts.env.launchersPath, env: opts.env, comfy: opts.comfy, db: opts.db }) }));
  return app;
}
