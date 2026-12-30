import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { outputFiles } from "../src/comfy.ts";
import { goPublic, startTestGate } from "./helpers.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("image-to-3D and MCP over HTTP", () => {
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let key = "";
  let bobKey = "";
  before(async () => {
    gate = await startTestGate();
    gate.config.setOverride("open");
    const make = (login: string) => {
      const user = gate.db.createUser({ name: login, login, dailyQuota: 20, rateLimitPerHour: 0 });
      return gate.db.issueKey(user.id, "test").plaintext;
    };
    key = make("alice@github");
    bobKey = make("bob@github");
  });
  after(async () => {
    await gate.close();
  });

  const headers = (token: string) => ({ authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" });
  const call = (path: string, token: string, init: RequestInit = {}) => fetch(`${gate.url}${path}`, { ...init, headers: headers(token) });
  const message = (method: string, params: unknown) => ({ method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const rpc = (token: string, method: string, params: unknown) => call("/mcp", token, message(method, params));
  const tool = async (name: string, args: unknown) =>
    (await (await rpc(key, "tools/call", { name, arguments: args })).json()) as {
      result: { isError?: boolean; content: Array<{ type: string; text: string }> };
    };

  it("accepts a key at the PC and never on the public address", async () => {
    await goPublic(gate);
    assert.equal((await rpc("cg_wrong", "tools/list", {})).status, 401);
    assert.equal((await gate.outside("/mcp", { ...message("tools/list", {}), headers: headers(key) })).status, 401);
    const res = await rpc(key, "tools/list", {});
    assert.equal(res.status, 200);
    const body = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    assert.ok(body.result.tools.some((t) => t.name === "submit_job"));
  });

  it("serves the skills and nothing outside them", async () => {
    const skills = JSON.parse((await tool("list_skills", {})).result.content[0].text) as Array<{ name: string; description: string; files: string[] }>;
    assert.deepEqual(skills.map((s) => s.name).sort(), ["bloodshot-character-pipeline", "build-localfield", "consistent-character", "critic-loop", "game-animation", "game-characters", "game-effects", "game-environments", "game-feel", "game-ui", "gate-3d-workflow", "hard-surface-cad", "make-a-game", "picture-direction", "product-ads", "roblox-mesh-cleanup", "short-film"]);
    assert.ok(skills.every((s) => s.description));
    assert.match((await tool("get_skill", { name: "gate-3d-workflow" })).result.content[0].text, /^---/);
    assert.match((await tool("get_skill", { name: "roblox-mesh-cleanup", file: "cleanup.py" })).result.content[0].text, /import bpy/);
    for (const args of [{ name: "..", file: "package.json" }, { name: "hard-surface-cad", file: "../../config.json" }]) {
      assert.equal((await tool("get_skill", args)).result.isError, true);
    }
  });

  it("runs image-to-3D from an upload, and keeps uploads private", async () => {
    const res = await call("/v1/uploads", key, { method: "POST", body: new Uint8Array(PNG) });
    assert.equal(res.status, 201);
    const image = ((await res.json()) as { data: { image: string } }).data.image;

    const stolen = await call("/v1/jobs", bobKey, {
      method: "POST",
      body: JSON.stringify({ template: "image-to-3d-draft", params: { image } }),
    });
    assert.equal(stolen.status, 400);

    const made = await tool("submit_job", { template: "image-to-3d-draft", params: { image } });
    assert.ok(!made.result.isError, made.result.content[0].text);
    const { job_id } = JSON.parse(made.result.content[0].text);
    const done = JSON.parse((await tool("wait_for_results", { job_ids: [job_id] })).result.content[0].text);
    assert.equal(done.jobs[0].status, "completed");
  });

  it("queues speech from the speak tool and rejects an unknown voice", async () => {
    const made = await tool("speak", { text: "Hello there", voice: "Male" });
    assert.ok(!made.result.isError, made.result.content[0].text);
    const [{ job_id }] = JSON.parse(made.result.content[0].text).jobs;
    const done = JSON.parse((await tool("wait_for_results", { job_ids: [job_id] })).result.content[0].text);
    assert.equal(done.jobs[0].status, "completed");
    const bad = await tool("speak", { text: "Hello", voice: "someone-else" });
    assert.ok(bad.result.isError);
  });

  it("keeps the other fields on a partial user update", () => {
    const user = gate.db.getUserByLogin("bob@github")!;
    const updated = gate.db.updateUser(user.id, { disabled: true, name: undefined, login: undefined });
    assert.equal(updated.disabled, true);
    assert.equal(updated.login, "bob@github");
  });

  it("collects 3D files as well as images from ComfyUI history", () => {
    const files = outputFiles({
      save: { "3d": [{ filename: "a.glb", subfolder: "3d", type: "output" }], camera_info: [null] },
      "9": { images: [{ filename: "b.png", subfolder: "", type: "output" }] },
    });
    assert.deepEqual(files.map((f) => f.filename).sort(), ["a.glb", "b.png"]);
  });
});
