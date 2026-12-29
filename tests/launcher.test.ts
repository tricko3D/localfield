import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { alice, githubHeaders, goPublic, ownerHeaders, PUBLIC, startTestGate } from "./helpers.ts";

const freePort = () => new Promise<number>((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); }); });
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe("programs outside ComfyUI", () => {
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let owner: Record<string, string>;
  let port: number;
  const server = (p: number) => ["-e", `console.log("ready");require("http").createServer((q,r)=>r.end("ok")).listen(${p},"127.0.0.1")`];
  const call = async (path = "", method = "GET") => (await (await fetch(`${gate.url}/admin/api/programs${path}`, { method, headers: owner })).json()) as any;
  const state = async (id: string) => (await call()).data.programs.find((p: { id: string }) => p.id === id).state;
  const until = async (id: string, wanted: string) => { for (let i = 0; i < 60 && (await state(id)) !== wanted; i++) await wait(100); assert.equal(await state(id), wanted); };

  before(async () => {
    gate = await startTestGate();
    owner = await ownerHeaders(gate);
    port = await freePort();
    const models = join(gate.root, "models");
    mkdirSync(models);
    for (const name of ["Some_Model-Q8.gguf", "mmproj-Some_Model.gguf", "Big-00001-of-00002.gguf", "Big-00002-of-00002.gguf"]) writeFileSync(join(models, name), "x");
    const program = (id: string, p: number, more = {}) => ({ id, name: id, command: process.execPath, args: server(p), health: `http://127.0.0.1:${p}/`, ...more });
    writeFileSync(gate.env.launchersPath, JSON.stringify({
      modelFolders: [models],
      programs: [program("one", port), program("two", await freePort()), { id: "broken", name: "broken", command: process.execPath, args: ["-e", "console.error('no such model');process.exit(3)"], gpu: false }, { id: "missing", name: "missing", command: "no-such-program-here", gpu: false }],
    }));
  });
  after(() => gate.close());

  it("lists language models once, with their picture add-on", async () => {
    const found = (await call()).data.programs.filter((p: { id: string }) => p.id.startsWith("gguf-"));
    assert.deepEqual(found.map((p: { name: string }) => p.name).sort(), ["Big-00001-of-00002", "Some Model-Q8"]);
    assert.match(found[0].about, /also reads pictures/);
  });

  it("starts one, holds studio jobs, gives the card to the next one, and stops it", async () => {
    await call("/one/start", "POST");
    await until("one", "running");
    const made = await fetch(`${gate.url}/api/app/create`, { method: "POST", headers: owner, body: JSON.stringify({ tool: "image", prompt: "a lamp", shape: "1:1", count: 1 }) });
    const { data } = (await made.json()) as any;
    await wait(900);
    assert.equal(gate.db.getJob(data.jobs[0].id)!.status, "approved");

    assert.equal((await call("/two/start", "POST")).ok, true);
    await until("two", "running");
    assert.equal(await state("one"), "off");
    await assert.rejects(fetch(`http://127.0.0.1:${port}/`));

    await call("/two/stop", "POST");
    assert.equal(await state("two"), "off");
    for (let i = 0; i < 40 && gate.db.getJob(data.jobs[0].id)!.status !== "completed"; i++) await wait(100);
    assert.equal(gate.db.getJob(data.jobs[0].id)!.status, "completed");
  });

  it("shows why a program ended or couldn't start", async () => {
    for (const [id, why] of [["broken", /no such model/], ["missing", /wasn't found/]] as const) {
      await call(`/${id}/start`, "POST");
      await until(id, "failed");
      assert.match((await call()).data.programs.find((p: { id: string }) => p.id === id).log, why);
    }
  });

  it("doesn't start anything that isn't on the PC's own list", async () => {
    assert.equal((await call("/calc.exe/start", "POST")).ok, false);
    assert.equal((await fetch(`${gate.url}/admin/api/programs`, { method: "PUT", headers: owner, body: "{}" })).status, 404);
  });

  it("is only for the owner", async () => {
    await goPublic(gate);
    assert.equal((await gate.outside("/admin/api/programs")).status, 401);
    const friend = await githubHeaders(gate, alice);
    assert.equal((await gate.outside("/admin/api/programs/one/start", { method: "POST", headers: { ...friend, origin: PUBLIC } })).status, 403);
    assert.equal(await state("one"), "off");
  });
});
