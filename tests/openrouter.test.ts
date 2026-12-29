import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { openDatabase } from "../src/db.ts";
import { requeueInterruptedJobs, waitForJob } from "../src/jobs.ts";
import { createOpenRouter } from "../src/openrouter.ts";
import { ownerHeaders, startTestGate } from "./helpers.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const KEY = "sk-or-v1-test-key-000000";
const IMAGE = "maker/pictures";

/** Stands in for openrouter.ai, with the answers its API reference describes. */
function fakeOpenRouter() {
  const seen: Array<{ method: string; path: string; auth?: string; idempotency?: string; body: any }> = [];
  const state = { polls: 0, challenge: "", refuse: 0 };
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const path = req.url!.replace("/api/v1", "");
    seen.push({ method: req.method!, path, auth: req.headers.authorization, idempotency: req.headers["idempotency-key"] as string, body });
    const send = (data: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    if (path === "/images/models") return send({ data: [
      { id: IMAGE, name: "Pictures", architecture: { input_modalities: ["text", "image"] }, supported_parameters: { aspect_ratio: { values: ["1:1", "16:9"] }, resolution: { values: ["1K"] }, input_references: { min: 0, max: 3 } } },
      { id: "maker/pictures-vector", name: "Vector", architecture: { input_modalities: ["text"] }, supported_parameters: {} },
    ] });
    if (path === "/videos/models") return send({ data: [
      { id: "maker/clips", name: "Clips", supported_durations: [-1, 8, 4], supported_resolutions: ["720p"], supported_aspect_ratios: ["16:9"], supported_frame_images: ["first_frame"], supported_tasks: null, required_input_modalities: ["text"], generate_audio: true },
      { id: "maker/talking-head", name: "Needs audio", supported_durations: [4], required_input_modalities: ["audio"] },
      { id: "maker/upscaler", name: "Upscaler", supported_durations: null },
    ] });
    if (path === "/auth/keys") return createHash("sha256").update(body.code_verifier).digest("base64url") === state.challenge && body.code === "good" ? send({ key: KEY }) : send({ error: { message: "Invalid code" } }, 403);
    if (req.headers.authorization !== `Bearer ${KEY}`) return send({ error: { message: "No auth" } }, 401);
    if (state.refuse) return send({ error: { message: "Insufficient credits" } }, state.refuse);
    if (path === "/key") return send({ data: { usage: 1.5, limit: 10, limit_remaining: 8.5, expires_at: null } });
    if (path === "/images") return send({ data: [{ b64_json: PNG.toString("base64"), media_type: "image/png" }], usage: { cost: 0.04 } });
    if (path === "/videos") return send({ id: "gen-vid-1", status: "pending" }, 202);
    if (path === "/videos/gen-vid-1") return send(++state.polls < 2 ? { status: "in_progress", progress: 40 } : { status: "completed", usage: { cost: 0.5 } });
    if (path === "/videos/gen-vid-1/content?index=0") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end("clip"); }
    send({}, 404);
  });
  return { server, seen, state };
}

describe("OpenRouter", () => {
  const fake = fakeOpenRouter();
  let cloudUrl: string;
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let owner: Record<string, string>;
  before(async () => {
    await new Promise<void>((r) => fake.server.listen(0, "127.0.0.1", r));
    cloudUrl = `http://127.0.0.1:${(fake.server.address() as AddressInfo).port}`;
    gate = await startTestGate({ cloud: (db) => createOpenRouter(db, cloudUrl, 20) });
    owner = await ownerHeaders(gate);
    gate.config.setOverride("open");
    gate.db.createUser({ name: "Alice", login: "alice@github", dailyQuota: 0, rateLimitPerHour: 0 });
  });
  after(async () => { await gate.close(); fake.server.close(); });

  const call = async (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${gate.url}${path}`, { method, headers, body: body ? (Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body)) : undefined, redirect: "manual" });
    return { status: res.status, location: res.headers.get("location"), body: (await res.json().catch(() => null)) as any };
  };
  const admin = (path: string, method = "GET", body?: unknown) => call(`/admin/api/openrouter${path}`, method, body, owner);
  const site = (path: string, method = "GET", body?: unknown) => call(path, method, body, owner);
  const make = async (body: unknown) => {
    const made = await site("/api/app/create", "POST", body);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return waitForJob(gate.db, made.body.data.jobs[0].id, 5000);
  };

  it("offers nothing until it is connected", async () => {
    assert.equal((await site("/api/app/session")).body.data.tools["openrouter-image"], undefined);
    assert.equal((await site("/api/app/create", "POST", { tool: "image", prompt: "x", cloud: { model: IMAGE } })).status, 403);
    assert.equal((await call("/admin/api/openrouter/start", "POST", {})).status, 401);
  });

  it("signs in with the account and keeps the key to itself", async () => {
    const { url, paste } = (await admin("/start", "POST", {})).body.data;
    const query = new URL(url).searchParams;
    assert.equal(paste, false);
    assert.match(query.get("callback_url")!, /^http:\/\/localhost:\d+\/openrouter\/callback$/);
    fake.state.challenge = query.get("code_challenge")!;
    assert.match((await call(`/openrouter/callback?code=good&state=made-up`)).location!, /problem=/);
    assert.equal((await admin("")).body.data.connected, false);
    assert.equal((await call(`/openrouter/callback?code=good&state=${query.get("state")}`)).location, `${gate.url}/admin/openrouter`);
    assert.match((await call(`/openrouter/callback?code=good&state=${query.get("state")}`)).location!, /problem=/);
    const now = await admin("");
    assert.deepEqual(now.body.data.account, { used: 1.5, limit: 10, left: 8.5, expires: null });
    assert.ok(!JSON.stringify(now.body).includes(KEY));
    assert.equal((await admin("", "PUT", { key: "sk-or-v1-wrong-key-0000" })).status, 502);
    assert.equal((await admin("", "PUT", { key: "hello" })).status, 400);
  });

  it("lists only models the studio can use", async () => {
    const { models } = (await site("/api/app/cloud-models")).body.data;
    assert.deepEqual(models.map((m: any) => m.id), [IMAGE, "maker/clips"]);
    assert.deepEqual(models[1].seconds, [4, 8]);
  });

  it("makes pictures and clips, and records what they cost", async () => {
    const { image } = (await site("/api/app/uploads", "POST", PNG)).body.data;
    const edited = await make({ tool: "edit", prompt: "make it blue", pictures: [image], cloud: { model: IMAGE, shape: "16:9" } });
    assert.equal(edited.status, "completed", edited.error ?? "");
    assert.equal(edited.params.cost, 0.04);
    assert.equal(gate.db.listOutputs(edited.id)[0].filename, "picture_1.png");
    const sent = fake.seen.find((s) => s.path === "/images")!.body;
    assert.deepEqual([sent.model, sent.prompt, sent.aspect_ratio], [IMAGE, "make it blue", "16:9"]);
    assert.match(sent.input_references[0].image_url.url, /^data:image\/png;base64,/);

    const clip = await make({ tool: "video", prompt: "she waves", picture: image, cloud: { model: "maker/clips", seconds: 4, sound: false } });
    assert.equal(clip.status, "completed", clip.error ?? "");
    assert.equal(gate.db.listOutputs(clip.id)[0].mime, "video/mp4");
    const asked = fake.seen.find((s) => s.path === "/videos")!;
    assert.deepEqual([asked.idempotency, asked.body.duration, asked.body.generate_audio, asked.body.frame_images[0].frame_type], [clip.id, 4, false, "first_frame"]);
    assert.equal(gate.comfy.submitted.length, 0);
  });

  it("says why a job failed", async () => {
    fake.state.refuse = 402;
    const failed = await make({ tool: "image", prompt: "x", cloud: { model: IMAGE } });
    fake.state.refuse = 0;
    assert.match(failed.error!, /enough credit/);
  });

  it("is never open to friends", async () => {
    const as = { "x-api-key": gate.db.issueKey(gate.db.getUserByLogin("alice@github")!.id, "test").plaintext };
    assert.equal((await call("/v1/create", "POST", { tool: "image", prompt: "x", cloud: { model: IMAGE } }, as)).status, 403);
    assert.equal((await call("/v1/jobs", "POST", { template: "openrouter-image", params: { model: IMAGE, prompt: "x" } }, as)).status, 403);
    assert.equal((await call("/v1/cloud-models", "GET", undefined, as)).status, 403);
    assert.ok(!JSON.stringify((await call("/v1/templates", "GET", undefined, as)).body).includes("openrouter"));
  });

  it("lets AI apps spend only after the owner says so", async () => {
    const user = gate.db.getUserByLogin("owner")!;
    const headers = { "x-api-key": gate.db.issueKey(user.id, "test").plaintext };
    const ask = () => call("/v1/create", "POST", { tool: "image", prompt: "x", cloud: { model: IMAGE } }, headers);
    const tools = async () => {
      const res = await call("/mcp", "POST", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream" });
      return JSON.stringify(res.body);
    };
    assert.equal((await ask()).status, 403);
    assert.ok(!(await tools()).includes("list_cloud_models"));
    await admin("", "PUT", { appsAllowed: true });
    assert.equal((await ask()).status, 201);
    assert.ok((await tools()).includes("list_cloud_models"));
  });

  it("forgets the key", async () => {
    await admin("", "DELETE");
    assert.equal((await admin("")).body.data.connected, false);
    assert.equal(gate.db.getSetting("openrouter.key"), "");
  });

  it("continues a clip after a restart, but never pays for a picture twice", () => {
    const db = openDatabase(":memory:");
    const user = db.createUser({ name: "O", login: "o", dailyQuota: 0, rateLimitPerHour: 0 });
    const running = (template: string) => {
      const job = db.createJob({ userId: user.id, template, params: {}, status: "approved", holdReason: null, idempotencyKey: null, promptPreview: "" });
      return db.updateJob(job.id, { status: "running", comfyPromptId: "gen-1" }).id;
    };
    const [clip, picture] = [running("openrouter-video"), running("openrouter-image")];
    requeueInterruptedJobs(db);
    assert.equal(db.nextRunnableJob(), null);
    assert.equal(db.nextRunnableJob(true)?.id, clip);
    assert.equal(db.getJob(clip)?.comfyPromptId, "gen-1");
    assert.equal(db.getJob(picture)?.status, "failed");
    db.close();
  });
});
