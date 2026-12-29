import assert from "node:assert/strict";
import { request } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, describe, it } from "node:test";
import { openDatabase } from "../src/db.ts";
import type { Mode, UserRecord } from "../src/types.ts";
import { requeueInterruptedJobs } from "../src/jobs.ts";
import { bob as bobAccount, githubHeaders, goPublic, ownerHeaders, startTestGate, tempDir } from "./helpers.ts";

describe("asking the owner about one person's jobs", () => {
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let owner: Record<string, string>;
  let alice: UserRecord;
  let bob: UserRecord;
  const keys: Record<string, Record<string, string>> = {};

  before(async () => {
    gate = await startTestGate();
    owner = { ...(await ownerHeaders(gate)), "content-type": "application/json" };
    const add = (name: string) => {
      const user = gate.db.createUser({ name, login: `${name}@github`, dailyQuota: 0, rateLimitPerHour: 0 });
      keys[user.id] = { authorization: `Bearer ${gate.db.issueKey(user.id, "test").plaintext}`, "content-type": "application/json" };
      return user;
    };
    alice = add("ann");
    bob = add("ben");
  });
  beforeEach(() => {
    gate.config.setOverride("open");
    gate.db.updateUser(alice.id, { askFirst: false });
  });
  after(() => gate.close());

  const send = async (user: UserRecord) => {
    const res = await fetch(`${gate.url}/v1/jobs`, { method: "POST", headers: keys[user.id], body: JSON.stringify({ template: "txt2img", params: { prompt: "a lantern" } }) });
    return { status: res.status, job: ((await res.json()) as any).data?.job };
  };
  const ask = (askFirst: unknown, headers = owner) => fetch(`${gate.url}/admin/api/users/${alice.id}`, { method: "PATCH", headers, body: JSON.stringify({ askFirst }) });
  const status = (id: string) => gate.db.getJob(id)!.status;
  const pause = () => new Promise((r) => setTimeout(r, 1000)); // longer than two rounds of the worker
  const finished = async (id: string) => {
    for (let i = 0; i < 100 && status(id) !== "completed"; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(status(id), "completed");
  };

  it("is off for everyone until the owner turns it on, and only for that person", async () => {
    assert.equal(alice.askFirst, false);
    await finished((await send(alice)).job.id);
    assert.equal((await ask(true)).status, 200);
    const held = (await send(alice)).job;
    assert.deepEqual([held.status, held.holdReason], ["pending", "person"]);
    await finished((await send(bob)).job.id);
    await pause();
    assert.equal(status(held.id), "pending", "an open gate doesn't let it through");
    const res = await fetch(`${gate.url}/admin/api/jobs/${held.id}/approve`, { method: "POST", headers: owner, body: "{}" });
    assert.equal(res.status, 200);
    await finished(held.id);
  });

  it("holds jobs the gate was holding, once the gate opens", async () => {
    gate.config.setOverride("manual");
    const held = (await send(alice)).job;
    const other = (await send(bob)).job;
    await ask(true);
    gate.config.setOverride("open");
    await finished(other.id);
    await pause();
    assert.equal(status(held.id), "pending");
    await ask(false);
    await finished(held.id);
  });

  it("never lets someone past a stricter gate", async () => {
    await ask(true);
    const answer = async (mode: Mode) => (gate.config.setOverride(mode), send(alice));
    assert.equal((await answer("closed")).status, 403);
    const held = (await answer("manual")).job;
    assert.deepEqual([held.status, held.holdReason], ["pending", "manual"]);
    await ask(false);
    await pause();
    assert.equal(status(held.id), "pending", "the gate still asks");
    await gate.jobs.cancel(held.id);
  });

  it("can only be changed by the owner, and a wrong value changes nothing", async () => {
    assert.ok([401, 403].includes((await ask(true, keys[alice.id])).status));
    await ask("yes");
    assert.equal(gate.db.getUser(alice.id)!.askFirst, false);
    await ask(true);
    await fetch(`${gate.url}/admin/api/users/${alice.id}`, { method: "PATCH", headers: owner, body: JSON.stringify({ dailyQuota: 0 }) });
    assert.equal(gate.db.getUser(alice.id)!.askFirst, true, "other changes leave it alone");
  });

  it("holds jobs from every way in: website, app, key and MCP", async () => {
    const jobs = () => gate.db.listJobs({ userId: carol.id });
    const carol = gate.db.createUser({ name: "carol", login: "carol@github", dailyQuota: 0, rateLimitPerHour: 0 });
    const key = { authorization: `Bearer ${gate.db.issueKey(carol.id, "test").plaintext}`, "content-type": "application/json", accept: "application/json, text/event-stream" };
    await goPublic(gate);
    const site = await githubHeaders(gate, bobAccount);
    await gate.outside("/api/app/access", { method: "POST", headers: { ...site, "content-type": "application/json" }, body: "{}" });
    await fetch(`${gate.url}/admin/api/access/${bobAccount.login}`, { method: "POST", headers: owner, body: JSON.stringify({ allow: true }) });
    const member = gate.db.listUsers().find((u) => u.login.toLowerCase().startsWith(bobAccount.login))!;
    for (const id of [carol.id, member.id]) assert.equal((await fetch(`${gate.url}/admin/api/users/${id}`, { method: "PATCH", headers: owner, body: JSON.stringify({ askFirst: true }) })).status, 200);

    const raw = JSON.stringify({ template: "txt2img", params: { prompt: "a kite" } });
    const easy = JSON.stringify({ tool: "image", prompt: "a kite" });
    const statuses: Record<string, number> = {};
    for (const [path, body] of [["/api/app/jobs", raw], ["/api/app/create", easy]]) statuses[path] = (await gate.outside(path, { method: "POST", headers: { ...site, "content-type": "application/json" }, body })).status;
    for (const [path, body] of [["/v1/jobs", raw], ["/v1/create", easy]]) statuses[path] = (await fetch(`${gate.url}${path}`, { method: "POST", headers: key, body })).status;
    for (const [path, status] of Object.entries(statuses)) assert.ok(status < 300, `${path} gave ${status}`);
    const once = { method: "POST", headers: { ...key, "idempotency-key": "same" }, body: raw };
    const first = ((await (await fetch(`${gate.url}/v1/jobs`, once)).json()) as any).data.job;
    const again = ((await (await fetch(`${gate.url}/v1/jobs`, once)).json()) as any).data.job;
    assert.deepEqual([again.id, again.status], [first.id, "pending"]);
    const before = jobs().length;
    for (const [name, args] of [["submit_job", { template: "txt2img", params: { prompt: "a kite" } }], ["generate_image", { prompt: "a kite" }], ["generate_video", { prompt: "a kite" }], ["speak", { text: "hello" }]] as const) {
      const res = await fetch(`${gate.url}/mcp`, { method: "POST", headers: key, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
      assert.doesNotMatch(await res.text(), /"isError":true|"error"/, name);
    }
    assert.equal(jobs().length, before + 4);
    requeueInterruptedJobs(gate.db);
    await pause();
    const held = [...jobs(), ...gate.db.listJobs({ userId: member.id })];
    assert.equal(held.length, 9);
    assert.deepEqual([...new Set(held.map((j) => `${j.status} ${j.holdReason}`))], ["pending person"]);
  });

  it("lets jobs that were already approved run", async () => {
    const job = gate.jobs.submit(alice, { template: "txt2img", params: { prompt: "x" } }, null);
    gate.db.updateUser(alice.id, { disabled: true }); // keeps it in line
    assert.equal(job.status, "approved");
    await ask(true);
    gate.db.updateUser(alice.id, { disabled: false });
    await finished(job.id);
  });

  it("keeps holding when opening hours start", async () => {
    await ask(true);
    const held = (await send(alice)).job;
    gate.db.updateJob(held.id, { holdReason: "hours" });
    gate.config.setOverride("hours");
    await pause();
    assert.equal(status(held.id), "pending");
    await gate.jobs.cancel(held.id);
  });

  /** Sends the headers and half the body, changes something, then sends the rest. */
  const slowly = (path: string, headers: Record<string, string>, body: string, meanwhile: () => void) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request(`${gate.url}${path}`, { method: "POST", headers: { ...headers, "content-length": String(Buffer.byteLength(body)) } }, async (res) => {
        let text = "";
        for await (const part of res) text += part;
        resolve({ status: res.statusCode!, body: text });
      });
      req.on("error", reject);
      req.write(body.slice(0, 5));
      setTimeout(() => (meanwhile(), req.end(body.slice(5))), 300);
    });

  it("counts for a request that was already on its way, and so does a block", async () => {
    const dora = gate.db.createUser({ name: "dora", login: "dora@github", dailyQuota: 0, rateLimitPerHour: 0 });
    const headers = { authorization: `Bearer ${gate.db.issueKey(dora.id, "test").plaintext}`, "content-type": "application/json", accept: "application/json, text/event-stream" };
    const params = { prompt: "a kite" };
    const ways: Array<[string, object]> = [
      ["/v1/jobs", { template: "txt2img", params }],
      ["/v1/create", { tool: "image", ...params }],
      ["/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "generate_image", arguments: params } }],
    ];
    const jobs = () => gate.db.listJobs({ userId: dora.id });
    for (const [path, body] of ways) {
      gate.db.updateUser(dora.id, { askFirst: false, disabled: false });
      const before = jobs().length;
      await slowly(path, headers, JSON.stringify(body), () => gate.db.updateUser(dora.id, { askFirst: true }));
      assert.equal(jobs().length, before + 1, path);
      const [job] = gate.db.listJobs({ userId: dora.id, newestFirst: true });
      assert.deepEqual([job.status, job.holdReason], ["pending", "person"], path);
      await gate.jobs.cancel(job.id);
      await slowly(path, headers, JSON.stringify(body), () => gate.db.updateUser(dora.id, { disabled: true }));
      assert.equal(jobs().length, before + 1, `${path} while being blocked`);
    }
    gate.db.updateUser(dora.id, { disabled: false });
    const picture = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const upload = await new Promise<number>((resolve) => {
      const bytes = Buffer.from(picture, "base64");
      const req = request(`${gate.url}/v1/uploads`, { method: "POST", headers: { ...headers, "content-type": "image/png", "content-length": String(bytes.length) } }, (res) => (res.resume(), resolve(res.statusCode!)));
      req.write(bytes.subarray(0, 20));
      setTimeout(() => (gate.db.updateUser(dora.id, { disabled: true }), req.end(bytes.subarray(20))), 300);
    });
    assert.equal(upload, 403);
  });

  it("keeps a long pile of waiting jobs out of everyone else's way", async () => {
    const emil = gate.db.createUser({ name: "emil", login: "emil@github", dailyQuota: 0, rateLimitPerHour: 0 });
    gate.db.updateUser(emil.id, { askFirst: true });
    const one = (user: UserRecord) => gate.jobs.submit(user, { template: "txt2img", params: { prompt: "a kite" } }, null);
    for (const w of gate.db.waitingByPerson()) for (const id of gate.db.waitingJobs(w.userId, w.newest)) gate.jobs.reject(id, "");
    for (let i = 0; i < 210; i++) one(emil);
    gate.config.setOverride("manual");
    const other = one(bob);
    const get = async (path: string) => ((await (await fetch(`${gate.url}/admin/api${path}`, { headers: owner })).json()) as any).data;
    const queue = await get("/queue");
    assert.deepEqual(queue.waiting.map((w: any) => [w.user.name, w.count]), [["emil", 210], ["ben", 1]]);
    assert.equal((await get("/status")).counts.pending, 211);
    assert.equal((await get(`/waiting/${emil.id}`)).jobs.length, 3);
    assert.equal((await get(`/waiting/${emil.id}?rows=500`)).jobs.length, 210);
    gate.config.setOverride("open");
    await finished(other.id);
    assert.ok((await get("/jobs")).jobs.some((j: any) => j.id === other.id), "finished jobs still show");

    await new Promise((r) => setTimeout(r, 5));
    const late = one(emil);
    const all = (approve: unknown, headers = owner) => fetch(`${gate.url}/admin/api/waiting/${emil.id}`, { method: "POST", headers, body: JSON.stringify({ approve, sentUntil: queue.waiting[0].newest }) });
    assert.ok([401, 403].includes((await all(true, keys[bob.id])).status));
    assert.equal((await all("yes")).status, 400);
    assert.equal(((await (await all(false)).json()) as any).data.answered, 210);
    assert.equal(status(late.id), "pending", "a job sent after the owner looked");
    assert.equal(gate.db.countJobs("pending"), 1);
    const newest = (await get("/queue")).waiting[0].newest;
    await fetch(`${gate.url}/admin/api/waiting/${emil.id}`, { method: "POST", headers: owner, body: JSON.stringify({ approve: true, sentUntil: newest }) });
    await finished(late.id);
  });

  it("tells the person's AI app what a job is waiting for", async () => {
    await ask(true);
    const call = async (name: string, args: object) => {
      const res = await fetch(`${gate.url}/mcp`, { method: "POST", headers: { ...keys[alice.id], accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
      const body = await res.text();
      return JSON.parse(body.slice(body.indexOf("{"))).result.content[0].text as string;
    };
    const made = JSON.parse(await call("generate_image", { prompt: "a kite" })).jobs[0];
    assert.equal(made.status, "pending");
    assert.match(made.waiting_for, /owner's approval/);
    assert.match(await call("cancel_job", { job_id: made.job_id }), /cancelled/);
  });
});

it("adds the setting to an older database without changing anyone", () => {
  const path = join(tempDir(), "gate.db");
  const first = openDatabase(path);
  const user = first.createUser({ name: "A", login: "a@github", dailyQuota: 7, rateLimitPerHour: 3 });
  first.close();
  const raw = new DatabaseSync(path);
  raw.exec("ALTER TABLE users DROP COLUMN ask_first");
  raw.close();
  const again = openDatabase(path);
  assert.deepEqual(again.getUser(user.id), user);
  assert.equal(again.updateUser(user.id, { askFirst: true }).askFirst, true);
  again.close();
});
