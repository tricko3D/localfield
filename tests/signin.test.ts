import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { alice, bob, boss, cookiesFrom, githubHeaders, goPublic, ownerHeaders, PASSWORD, PUBLIC, signInWithPassword, startTestGate } from "./helpers.ts";

type Gate = Awaited<ReturnType<typeof startTestGate>>;
type Headers = Record<string, string>;
const data = async (res: Response) => ((await res.json()) as { data: any }).data;
const json = (body: unknown, headers: Headers = {}): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const LIMITS = { dailyQuota: 0, rateLimitPerHour: 0 };

describe("who gets in", () => {
  let gate: Gate;
  let owner: Headers;
  before(async () => { gate = await startTestGate(); });
  after(async () => { await gate.close(); });
  const session = async (headers: Headers = {}) => data(await gate.outside("/api/app/session", { headers }));

  /** Sends exactly these headers, which fetch would not. */
  const raw = (path: string, headers: Headers) =>
    new Promise<number>((resolve, reject) => {
      request({ host: "127.0.0.1", port: gate.port, path, headers }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }).on("error", reject).end();
    });

  it("asks for a password even at the PC", async () => {
    const at = async () => data(await fetch(`${gate.url}/api/app/session`));
    assert.deepEqual([(await at()).state, (await at()).needsPassword], ["signed-out", true]);
    assert.equal((await fetch(`${gate.url}/api/app/password`, json({ password: "short" }))).status, 400);
    assert.equal((await fetch(`${gate.url}/admin/api/users`)).status, 401);
    owner = await ownerHeaders(gate);
    assert.equal((await fetch(`${gate.url}/admin/api/users`, { headers: owner })).status, 200);
    assert.equal((await fetch(`${gate.url}/api/app/password`, json({ password: "another-password" }))).status, 409);
    assert.equal((await signInWithPassword(gate, "wrong-password")).status, 401);
  });

  it("refuses strange host names, other devices and other websites", async () => {
    const host = `127.0.0.1:${gate.port}`;
    assert.equal(await raw("/health", { host }), 200);
    assert.equal(await raw("/studio", { host }), 302, "moves to localhost, where the cookie works");
    assert.equal(await raw("/health", { host: `attacker.example:${gate.port}` }), 403);
    assert.equal(await raw("/health", { host, "cf-ray": "x" }), 403, "tunnel visitors can't pose as the PC");
    const far = await gate.app.request("/health", { headers: { host: "localhost" } }, { incoming: { socket: { remoteAddress: "192.168.1.20", remotePort: 1, remoteFamily: "IPv4" } } });
    assert.equal(far.status, 403);
    for (const origin of ["https://attacker.example", "null"]) {
      assert.equal((await fetch(`${gate.url}/admin/api/invites`, json({}, { ...owner, origin }))).status, 403, origin);
    }
  });

  it("saves the public address at the PC without showing the secret again", async () => {
    const save = (body: object) => fetch(`${gate.url}/admin/api/public`, { ...json(body, owner), method: "PUT" });
    const good = { url: PUBLIC, githubId: "test-client-id", githubSecret: "test-client-secret", owner: "Boss" };
    for (const bad of [{ url: "http://studio.example.com" }, { url: `${PUBLIC}/mcp` }, { url: "nope" }, { githubSecret: "" }]) assert.equal((await save({ ...good, ...bad })).status, 400, JSON.stringify(bad));
    const saved = await (await save(good)).text();
    assert.ok(saved.includes("boss") && !saved.includes("test-client-secret"));
  });

  it("never takes the password, or a cookie from the PC, on the public address", async () => {
    const res = await gate.outside("/api/auth/sign-in/email", json({ email: "owner@localfield.invalid", password: PASSWORD }, { origin: PUBLIC }));
    assert.equal(res.status, 404);
    assert.equal((await gate.outside("/api/app/password", json({ password: "another-password" }))).status, 403);
    assert.equal((await gate.outside("/admin/api/users", { headers: { cookie: owner.cookie } })).status, 401);
    for (const path of ["/api/auth/sign-up/email", "/api/auth/get-session", "/api/auth/update-user", "/api/auth/list-sessions"]) assert.equal((await gate.outside(path, json({}, { origin: PUBLIC }))).status, 404, path);
  });

  it("lets in the owner's GitHub account, and nobody else's, as owner", async () => {
    const outside = await githubHeaders(gate, boss);
    assert.equal((await gate.outside("/admin/api/users", { headers: outside })).status, 200);
    assert.equal((await gate.outside("/admin/api/public", { ...json({}, outside), method: "PUT" })).status, 403, "the address only changes at the PC");
    assert.equal(gate.db.listUsers().length, 1, "password and GitHub are the same person");
    const friend = await githubHeaders(gate, alice);
    assert.equal((await gate.outside("/admin/api/users", { headers: friend })).status, 403);
    assert.equal((await githubHeaders(gate, { ...boss, id: 4242 }).then((h) => gate.outside("/admin/api/users", { headers: h }))).status, 403, "the same name on another account");
  });

  it("lets someone ask, and the owner answer", async () => {
    const friend = await githubHeaders(gate, alice);
    assert.equal((await session(friend)).state, "new");
    assert.equal((await session()).mcpUrl, `${PUBLIC}/mcp`, "the front page can offer Add to Claude before anyone signs in");
    assert.equal((await gate.outside("/api/app/create", json({ tool: "image", prompt: "x" }, friend))).status, 401);
    await gate.outside("/api/app/access", json({ note: "Hi, it's me" }, friend));
    assert.equal((await session(friend)).state, "waiting");
    const { requests } = await data(await fetch(`${gate.url}/admin/api/access`, { headers: owner }));
    assert.deepEqual([requests[0].login, requests[0].note], ["alice", "Hi, it's me"]);
    await fetch(`${gate.url}/admin/api/access/alice`, json({ allow: true }, owner));
    assert.deepEqual([(await session(friend)).state, (await session(friend)).owner], ["member", false]);
  });

  it("lets one person in with an invite link", async () => {
    const make = async () => data(await fetch(`${gate.url}/admin/api/invites`, json({ note: "For Bob" }, owner)));
    const { link, invite } = await make();
    const path = `/api/app${new URL(link).pathname.replace("/invite/", "/invites/")}`;
    assert.ok(!JSON.stringify(gate.db.raw.prepare("SELECT * FROM invites").all()).includes(link.split("/").at(-1)!), "only a hash is stored");
    assert.equal((await gate.outside(path, json({}))).status, 401, "sign in first");
    const bobs = await githubHeaders(gate, bob);
    assert.equal((await gate.outside(path, json({}, bobs))).status, 201);
    assert.equal((await session(bobs)).state, "member");
    const third = await githubHeaders(gate, { id: 7, login: "carol", name: "Carol" });
    assert.equal((await gate.outside(path, json({}, third))).status, 401, "used once");
    const second = await make();
    await fetch(`${gate.url}/admin/api/invites/${second.invite.id}`, { method: "DELETE", headers: owner });
    assert.notEqual(second.invite.id, invite.id);
    assert.equal((await gate.outside(`/api/app/invites/${second.link.split("/").at(-1)}`, json({}, third))).status, 401, "cancelled");
    const late = await make();
    gate.db.raw.prepare("UPDATE invites SET expires_at = 1").run();
    assert.equal((await gate.outside(`/api/app/invites/${late.link.split("/").at(-1)}`, json({}, third))).status, 401, "expired");
  });

  it("keeps an invite unused when the owner opens it", async () => {
    const { link } = await data(await fetch(`${gate.url}/admin/api/invites`, json({ note: "Test" }, owner)));
    const path = `/api/app/invites/${link.split("/").at(-1)}`;
    const people = gate.db.listUsers().length;
    assert.equal((await gate.outside(path, json({}, await githubHeaders(gate, boss)))).status, 201);
    assert.equal(gate.db.listUsers().length, people, "no second account");
    assert.equal((await data(await gate.outside(path))).valid, true, "still works for a friend");
  });

  it("moves plain http visitors to https", async () => {
    const res = await gate.outside("/skills?a=1", { headers: { "x-forwarded-proto": "http" } });
    assert.deepEqual([res.status, res.headers.get("location")], [308, `${PUBLIC}/skills?a=1`]);
    const secure = await gate.outside("/skills", { headers: { "x-forwarded-proto": "https" } });
    assert.deepEqual([secure.status, secure.headers.has("strict-transport-security")], [200, true]);
    assert.equal((await fetch(`${gate.url}/health`)).headers.has("strict-transport-security"), false);
  });

  it("lets the owner replace a forgotten password", async () => {
    gate.login.forgetPassword();
    assert.equal((await fetch(`${gate.url}/admin/api/users`, { headers: owner })).status, 401);
    owner = await ownerHeaders(gate);
    assert.equal((await fetch(`${gate.url}/admin/api/users`, { headers: owner })).status, 200);
  });
});

it("ties people from before the sign-in page to their GitHub number", async () => {
  const gate = await startTestGate();
  const before = gate.db.createUser({ name: "Alice", login: "alice@github", ...LIMITS });
  await goPublic(gate);
  const friend = await githubHeaders(gate, { ...alice, login: "alice-renamed" });
  assert.equal((await data(await gate.outside("/api/app/session", { headers: friend }))).state, "member");
  assert.equal(gate.db.listUsers().find((u) => u.name === "Alice")?.id, before.id);
  const impostor = await githubHeaders(gate, { id: 666, login: "alice", name: "Not Alice" });
  assert.equal((await data(await gate.outside("/api/app/session", { headers: impostor }))).state, "new");
  await gate.close();
});

describe("AI apps", () => {
  const VERIFIER = "v".repeat(50);
  const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
  let gate: Gate;
  let friend: Headers;
  before(async () => {
    gate = await startTestGate();
    gate.config.setOverride("open");
    await goPublic(gate);
    gate.login.admit(`github:${alice.id}`, alice.login, alice.name, LIMITS);
    friend = await githubHeaders(gate, alice);
  });
  after(async () => { await gate.close(); });

  /** Answers the consent page the way the website does. */
  const consent = async (authorize: string, who: Headers, accept = true) => {
    const res = await gate.outside(authorize.replace(PUBLIC, ""), { headers: { cookie: who.cookie } });
    const page = new URL(res.headers.get("location") ?? "/none", PUBLIC);
    if (page.pathname !== "/allow") return { status: res.status, page, redirect: "" };
    const reply = await gate.outside("/api/auth/oauth2/consent", json({ accept, oauth_query: page.search.slice(1) }, who));
    const body = (await reply.json()) as { url?: string; redirect_uri?: string };
    return { status: reply.status, page, redirect: body.url ?? "" };
  };
  const register = async (redirect: string, extra = {}) => (await gate.outside("/api/auth/oauth2/register", json({ client_name: "Test app", redirect_uris: [redirect], token_endpoint_auth_method: "none", ...extra }))).json() as Promise<any>;
  const authorizeUrl = (client: string, redirect: string, change: Record<string, string> = {}) =>
    `/api/auth/oauth2/authorize?${new URLSearchParams({ client_id: client, redirect_uri: redirect, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "abc", scope: "studio offline_access", resource: `${PUBLIC}/mcp`, ...change })}`;
  const token = async (fields: Record<string, string>) => {
    const res = await gate.outside("/api/auth/oauth2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
    return { status: res.status, body: (await res.json()) as any };
  };
  const me = async (access: string) => (await gate.outside("/v1/me", { headers: { authorization: `Bearer ${access}` } })).status;
  const connect = async (who = friend) => {
    const redirect = "http://127.0.0.1:5123/callback";
    const { client_id } = await register(redirect);
    const { redirect: back } = await consent(authorizeUrl(client_id, redirect), who);
    const fields = { grant_type: "authorization_code", code: new URL(back).searchParams.get("code")!, client_id, redirect_uri: redirect, code_verifier: VERIFIER, resource: `${PUBLIC}/mcp` };
    return { client_id, back: new URL(back), fields, tokens: (await token(fields)).body };
  };

  it("connects a standard MCP client from start to finish", async () => {
    const saved: { client?: any; tokens?: any; verifier?: string; url?: URL } = {};
    const provider: OAuthClientProvider = {
      redirectUrl: "http://localhost:5123/callback",
      clientMetadata: { client_name: "Test app", redirect_uris: ["http://localhost:5123/callback"] },
      clientInformation: () => saved.client,
      saveClientInformation: (info) => void (saved.client = info),
      tokens: () => saved.tokens,
      saveTokens: (tokens) => void (saved.tokens = tokens),
      redirectToAuthorization: (url) => void (saved.url = url),
      saveCodeVerifier: (verifier) => void (saved.verifier = verifier),
      codeVerifier: () => saved.verifier!,
    };
    const viaTunnel = async (input: string | URL, init?: RequestInit) => gate.outside(String(input).replace(PUBLIC, ""), { ...init, headers: Object.fromEntries(new globalThis.Headers(init?.headers)) });
    const open = () => new StreamableHTTPClientTransport(new URL(`${PUBLIC}/mcp`), { authProvider: provider, fetch: viaTunnel });
    const first = open();
    await assert.rejects(new Client({ name: "t", version: "1" }).connect(first), UnauthorizedError);
    assert.equal(saved.url!.origin, PUBLIC);
    const { page, redirect } = await consent(saved.url!.href, friend);
    assert.equal((await data(await gate.outside(`/api/app/app-name?client_id=${page.searchParams.get("client_id")}`, { headers: friend }))).name, "Test app");
    await first.finishAuth(new URL(redirect).searchParams.get("code")!);

    const client = new Client({ name: "t", version: "1" });
    await client.connect(open());
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const name of ["generate_image", "generate_video", "run_app", "save_character"]) assert.ok(tools.includes(name), name);
    assert.ok((await client.listPrompts()).prompts.some((p) => p.name === "short-film"));
    const made = (await client.callTool({ name: "run_app", arguments: { app: "relight", pictures: ["upload:000000000000000000000000"] } })) as any;
    assert.ok(made.isError, "an unknown picture is refused");
    const image = JSON.parse(((await client.callTool({ name: "generate_image", arguments: { prompt: "a kite", cinema: { lens: "Macro" } } })) as any).content[0].text);
    const results = (await client.callTool({ name: "wait_for_results", arguments: { job_ids: [image.jobs[0].job_id] } })) as any;
    assert.equal(JSON.parse(results.content[0].text).jobs[0].status, "completed");
    const link = /https\S+\/files\/[\w-]+/.exec(results.content[1].text)![0];
    const file = await gate.outside(link.replace(PUBLIC, ""));
    assert.equal(file.status, 200);
    assert.match(file.headers.get("cache-control")!, /private/);
    await client.close();
  });

  it("works for an app on the web, with its own secret", async () => {
    const redirect = "https://claude.ai/api/mcp/auth_callback";
    const { client_id, client_secret } = await register(redirect, { token_endpoint_auth_method: "client_secret_post" });
    const { redirect: back } = await consent(authorizeUrl(client_id, redirect), friend);
    assert.ok(back.startsWith(redirect));
    const { status, body } = await token({ grant_type: "authorization_code", code: new URL(back).searchParams.get("code")!, client_id, client_secret, redirect_uri: redirect, code_verifier: VERIFIER, resource: `${PUBLIC}/mcp` });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(await me(body.access_token), 200);
  });

  it("gives tokens once and renews them", async () => {
    const { client_id, back, fields, tokens } = await connect();
    assert.equal(back.searchParams.get("state"), "abc");
    assert.equal(await me(tokens.access_token), 200);
    assert.equal(await me(tokens.refresh_token), 401);
    const next = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id, resource: `${PUBLIC}/mcp` });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.equal(await me(next.body.access_token), 200);
    assert.notEqual((await token(fields)).status, 200, "a code works once");
  });

  it("refuses an app that wasn't given the studio", async () => {
    const redirect = "http://127.0.0.1:5123/callback";
    const { client_id } = await register(redirect);
    const { redirect: back } = await consent(authorizeUrl(client_id, redirect, { scope: "offline_access" }), friend);
    const { status, body } = await token({ grant_type: "authorization_code", code: new URL(back).searchParams.get("code")!, client_id, redirect_uri: redirect, code_verifier: VERIFIER, resource: `${PUBLIC}/mcp` });
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(await me(body.access_token), 401);
  });

  it("keeps working after the browser signs out, and stops when disconnected", async () => {
    const who = await githubHeaders(gate, alice);
    const { client_id, tokens } = await connect(who);
    await gate.outside("/api/auth/sign-out", json({}, who));
    assert.equal((await data(await gate.outside("/api/app/session", { headers: who }))).state, "signed-out");
    const renewed = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id, resource: `${PUBLIC}/mcp` });
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.equal(await me(renewed.body.access_token), 200);

    const { apps } = await data(await gate.outside("/api/app/apps", { headers: friend }));
    assert.ok(apps.length > 0 && apps.every((a: { app: string }) => a.app === "Test app"));
    for (const app of apps) await gate.outside(`/api/app/apps/${app.id}`, { method: "DELETE", headers: friend });
    assert.equal(await me(renewed.body.access_token), 401);
    assert.notEqual((await token({ grant_type: "refresh_token", refresh_token: renewed.body.refresh_token, client_id, resource: `${PUBLIC}/mcp` })).status, 200);
  });

  it("refuses unsafe sign-in requests", async () => {
    for (const uri of ["http://evil.example/cb", "javascript:alert(1)", "http://127.0.0.1.evil.example/cb"]) assert.ok(!(await register(uri)).client_id, uri);
    const redirect = "http://127.0.0.1:5123/callback";
    const { client_id } = await register(redirect);
    const bad: Array<Record<string, string>> = [{ redirect_uri: "http://127.0.0.1:5123/other" }, { redirect_uri: "https://evil.example/callback" }, { code_challenge_method: "plain" }, { resource: "https://other.example/mcp" }, { client_id: "app_x" }];
    for (const change of bad) assert.ok(!new URL((await consent(authorizeUrl(client_id, redirect, change), friend)).redirect || PUBLIC).searchParams.has("code"), JSON.stringify(change));
    const stranger = await githubHeaders(gate, { id: 99, login: "mallory", name: "Mallory" });
    assert.equal((await consent(authorizeUrl(client_id, redirect), stranger)).status, 403, "people without access can't allow an app");
    assert.equal((await consent(authorizeUrl(client_id, redirect), { ...friend, origin: "https://evil.example" })).status, 403);
    const denied = new URL((await consent(authorizeUrl(client_id, redirect), friend, false)).redirect);
    assert.equal(denied.searchParams.get("error"), "access_denied");
  });

  it("stops an app as soon as its person has no access", async () => {
    const { tokens } = await connect();
    gate.db.raw.prepare("DELETE FROM identities WHERE account = ?").run(`github:${alice.id}`);
    assert.equal(await me(tokens.access_token), 401);
    gate.db.raw.prepare("INSERT INTO identities VALUES (?, ?)").run(`github:${alice.id}`, gate.db.getUserByLogin("alice@github")!.id);
  });

  it("keeps tokens to the address they were made for", async () => {
    const { tokens } = await connect();
    assert.equal((await fetch(`${gate.url}/v1/me`, { headers: { authorization: `Bearer ${tokens.access_token}` } })).status, 401);
  });

  it("limits how often one address can try", async () => {
    const from = { origin: PUBLIC, "cf-connecting-ip": "203.0.113.9" };
    const tries = [];
    for (let i = 0; i < 8; i++) tries.push((await gate.outside("/api/auth/oauth2/register", json({ redirect_uris: ["http://127.0.0.1/cb"], token_endpoint_auth_method: "none" }, from))).status);
    assert.equal(tries.at(-1), 429, tries.join());
    const guesses = [];
    for (let i = 0; i < 6; i++) guesses.push((await signInWithPassword(gate, "wrong-password")).status);
    assert.equal(guesses.at(-1), 429, guesses.join());
  });

  it("tells apps where to sign in", async () => {
    const res = await gate.outside("/mcp", json({}));
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate")!, /resource_metadata="https:\/\/studio\.example\.com\/\.well-known\/oauth-protected-resource\/mcp"/);
    const info = (await (await gate.outside("/.well-known/oauth-protected-resource/mcp")).json()) as { resource: string; authorization_servers: string[] };
    assert.equal(info.resource, `${PUBLIC}/mcp`);
    const server = (await (await gate.outside("/.well-known/oauth-authorization-server/api/auth")).json()) as { issuer: string; registration_endpoint: string };
    assert.equal(server.issuer, info.authorization_servers[0]);
    assert.ok(server.registration_endpoint.startsWith(PUBLIC));
  });
});

describe("the public pages", () => {
  it("offers the skills without a sign-in, and nothing else from the folder", async () => {
    const gate = await startTestGate();
    await goPublic(gate);
    assert.match(await (await gate.outside("/llms.txt")).text(), /AGENTS\.md/);
    assert.match(await (await gate.outside("/skills/short-film/SKILL.md")).text(), /^---/);
    for (const path of ["/skills/short-film/..%2F..%2Fpackage.json", "/skills/..%2Fsrc/app.ts", "/skills/none/SKILL.md"]) assert.equal((await gate.outside(path)).status, 404, path);
    await gate.close();
  });
});

describe("creating", () => {
  let gate: Gate;
  let owner: Headers;
  const keys: Record<string, string> = {};
  before(async () => {
    gate = await startTestGate();
    owner = await ownerHeaders(gate);
    for (const name of ["alice", "bob"]) keys[name] = gate.db.issueKey(gate.db.createUser({ name, login: `${name}@github`, ...LIMITS }).id, "test").plaintext;
  });
  after(async () => { await gate.close(); });
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const send = async (who: string | null, path: string, body?: unknown, method = body ? "POST" : "GET") => {
    const res = await fetch(`${gate.url}${who ? "/v1" : "/api/app"}${path}`, { method, headers: who ? { authorization: `Bearer ${keys[who]}` } : owner, body: Buffer.isBuffer(body) ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: (await res.json()) as any };
  };

  it("lets the owner work while the gate is closed to everyone else", async () => {
    gate.config.setOverride("closed");
    assert.equal((await send(null, "/create", { tool: "image", prompt: "a kite" })).status, 201);
    assert.equal((await send("alice", "/create", { tool: "image", prompt: "a kite" })).body.error.code, "GATE_CLOSED");
    gate.config.setOverride("open");
  });

  it("keeps each person's characters and work private", async () => {
    const { image } = (await send("alice", "/uploads", PNG)).body.data;
    const { member } = (await send("alice", "/cast", { name: "Mira", images: [image] })).body.data;
    const made = await send("alice", "/create", { tool: "image", prompt: "on a train", character: "mira", shape: "9:16" });
    assert.equal(made.body.data.jobs[0].template, "studio-scene");
    assert.equal((await send("bob", `/cast/${member.id}`, undefined, "DELETE")).status, 404);
    assert.equal((await send("bob", "/jobs", { template: "studio-edit", params: { prompt: "x", image: `cast:${member.id}/0` } })).status, 404);
    assert.equal((await send("bob", `/jobs/${made.body.data.jobs[0].id}`)).status, 404);
    assert.equal((await send("alice", `/cast/${member.id}`, undefined, "DELETE")).status, 200);
  });

  it("takes a picture through an upload link, once it's made", async () => {
    const { link } = (await send("alice", "/upload-link", {})).body.data;
    const sent = await fetch(`${gate.url}${link}`, { method: "POST", body: new Uint8Array(PNG) });
    assert.match((await data(sent)).image, /^upload:/);
    assert.equal((await fetch(`${gate.url}/files/unknown`, { method: "POST", body: new Uint8Array(PNG) })).status, 401);
  });

  it("lets every studio tool take a picture another tool made", () => {
    const tools = gate.jobs.templates().filter((t) => /^(studio|image-to-3d)-/.test(t.manifest.name) && t.manifest.params.image);
    assert.ok(tools.length >= 7);
    for (const { manifest } of tools) assert.equal(manifest.limits?.maxResolution, 2048, manifest.name);
  });

  it("plans every tool into jobs the templates accept", async () => {
    const { image } = (await send(null, "/uploads", PNG)).body.data;
    const requests = [
      { tool: "edit", prompt: "x", pictures: [image] }, { tool: "app", app: "nine-shots", pictures: [image] }, { tool: "app", app: "outfit-swap", pictures: [image, image] },
      { tool: "video", prompt: "x" }, { tool: "video", prompt: "x", picture: image, tall: true, quality: "full", seconds: "5" }, { tool: "voice", text: "Hi" },
      { tool: "3d", picture: image }, { tool: "cutout", picture: image }, { tool: "enlarge", picture: image, times: 4 },
    ];
    for (const r of requests) assert.equal((await send(null, "/create", r)).status, 201, JSON.stringify(r));
    for (const r of [{ tool: "app", app: "poster", pictures: [image] }, { tool: "app", app: "relight", pictures: [image], option: "no" }, { tool: "image", prompt: "x", cinema: { lens: "no" } }, { tool: "nope" }]) {
      assert.equal((await send(null, "/create", r)).status, 400, JSON.stringify(r));
    }
  });
});
