import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import type { GateDb } from "./db.ts";
import { GateError, okBody } from "./errors.ts";
import { doorOf, requireSameOrigin } from "./http.ts";
import type { Login, Person } from "./login.ts";
import { fileResponse } from "./media.ts";
import { isRemote } from "./openrouter.ts";
import { REPO_URL } from "./presets.ts";
import { evaluateMode } from "./schedule.ts";
import { listSkills } from "./skills.ts";
import type { createConfigStore } from "./state.ts";
import type { Caller } from "./user-api.ts";

const DIST = fileURLToPath(new URL("../web/dist/", import.meta.url));
const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".mp4": "video/mp4", ".woff2": "font/woff2" };
const PAGE_HEADERS = {
  "cache-control": "no-cache",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'self'; connect-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

export function page(origin: string): Response {
  const file = join(DIST, "index.html");
  if (!existsSync(file)) return new Response("The website isn't built yet. Run: npm run build:web", { status: 503 });
  return new Response(readFileSync(file, "utf8").replaceAll("{{origin}}", origin), { headers: { ...PAGE_HEADERS, "content-type": "text/html; charset=utf-8" } });
}

export async function asset(name: string, range?: string): Promise<Response> {
  const type = TYPES[extname(name)];
  if (!type || !/^[\w.-]+$/.test(name) || !existsSync(join(DIST, "assets", name))) return new Response(null, { status: 404 });
  return fileResponse(join(DIST, "assets", name), type, "public, max-age=31536000, immutable", range);
}

/** The picture for link previews. */
export const shareImage = (): Response => new Response(new Uint8Array(readFileSync(join(DIST, "share.jpg"))), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" } });

/** The same facts as the landing page, for an agent that was only given the address. */
export function llmsTxt(origin: string): string {
  const skills = listSkills().map((s) => `- [${s.name}](${origin}/skills/${s.name}/SKILL.md): ${s.description}`);
  return `# LocalField

> A creative studio on one person's own graphics card: pictures, edits, video, speech and 3D with open models in ComfyUI. Friends and their AI apps use it by invitation.

## Build your own

- [Source code](${REPO_URL}): clone it, then follow AGENTS.md. It is written for an agent that sets LocalField up together with a person.

## Use this one

- MCP server: ${origin}/mcp (streamable HTTP, OAuth sign-in, needs an invitation from the owner)

## Skills

${skills.join("\n")}
`;
}

const personOf = (c: Context, login: Login): Promise<Person | null> => {
  requireSameOrigin(c);
  return login.person(c.req.raw.headers, doorOf(c, login).origin);
};

/** Who is using the website, from their sign-in cookie. */
export async function siteCaller(c: Context, login: Login): Promise<Caller> {
  const person = await personOf(c, login);
  if (!person?.user) throw new GateError("UNAUTHORIZED", person ? "Ask the owner for access first" : "Sign in first", 401);
  return { user: person.user, owner: person.owner };
}

/** The website's own endpoints: who am I, joining, and connected apps. */
export function createSiteApi(opts: {
  db: GateDb;
  jobTemplates: () => Array<{ manifest: { name: string }; enabled: boolean }>;
  config: ReturnType<typeof createConfigStore>;
  login: Login;
}) {
  const { db, login } = opts;
  const site = new Hono();
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const signedIn = async (c: Context): Promise<Person> => {
    const person = await personOf(c, login);
    if (!person) throw new GateError("UNAUTHORIZED", "Sign in first", 401);
    return person;
  };

  site.get("/session", async (c) => {
    const person = await personOf(c, login);
    const { pc, origin } = doorOf(c, login);
    // Until someone is let in, the page only learns how to sign in.
    const visitor = { onPc: pc, needsPassword: pc && login.needsPassword(), owner: person?.owner ?? false, login: person?.login ?? "", name: person?.name ?? "",
      // The public address also works at the PC, and keeps working on every other device.
      mcpUrl: `${login.publicOrigin() || origin}/mcp` };
    if (!person?.user) return c.json(okBody({ ...visitor, state: !person ? "signed-out" : login.isWaiting(person) ? "waiting" : "new" }));
    return c.json(
      okBody({
        ...visitor,
        state: "member",
        name: person.user.name,
        blocked: person.user.disabled,
        gate: evaluateMode(opts.config.get()).effectiveMode,
        queue: db.listJobs({ status: ["approved", "running"], limit: 200 }).length,
        tools: Object.fromEntries(opts.jobTemplates().filter((t) => person.owner || !isRemote(t.manifest.name)).map((t) => [t.manifest.name, t.enabled])),
      }),
    );
  });

  site.post("/password", async (c) => {
    requireSameOrigin(c);
    if (!doorOf(c, login).pc) throw new GateError("FORBIDDEN", "Choose the password on the PC itself", 403);
    await login.choosePassword((await body(c)).password);
    return c.json(okBody({ saved: true }), 201);
  });

  site.post("/access", async (c) => {
    const person = await signedIn(c);
    const { note } = await body(c);
    if (!person.user) login.ask(person, typeof note === "string" ? note.trim() : "");
    return c.json(okBody({ asked: true }), 201);
  });
  site.get("/invites/:token", (c) => c.json(okBody({ valid: login.checkInvite(c.req.param("token")) })));
  site.post("/invites/:token", async (c) => {
    const { limits } = opts.config.get();
    login.acceptInvite(c.req.param("token"), await signedIn(c), { dailyQuota: limits.defaultDailyQuota, rateLimitPerHour: limits.defaultRateLimitPerHour });
    return c.json(okBody({ joined: true }), 201);
  });

  site.get("/apps", async (c) => c.json(okBody({ apps: login.apps((await siteCaller(c, login)).user.id) })));
  site.delete("/apps/:id", async (c) => {
    login.disconnect(c.req.param("id"), (await siteCaller(c, login)).user.id);
    return c.json(okBody({ removed: true }));
  });
  site.get("/app-name", async (c) => {
    await signedIn(c);
    const app = login.appName(c.req.query("client_id") ?? "");
    if (!app) throw new GateError("VALIDATION_ERROR", "This app isn't registered here. Start the sign-in again from the app.", 404);
    return c.json(okBody({ name: app.name || "An AI app" }));
  });
  return site;
}
