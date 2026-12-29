import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { createMockComfy } from "../src/comfy.ts";
import { openDatabase } from "../src/db.ts";
import { mimeForFile } from "../src/media.ts";
import { ownerHeaders, startTestGate, tempDir } from "./helpers.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const CLIP = Buffer.from("0123456789");

describe("previews in the owner dashboard", () => {
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let jobId: string;
  let owner: Record<string, string>;

  before(async () => {
    gate = await startTestGate({ comfy: createMockComfy({ images: [{ filename: "clip.mp4", bytes: CLIP }] }) });
    owner = await ownerHeaders(gate);
    gate.config.setOverride("open");
    const user = gate.db.createUser({ name: "Alice", login: "alice@github", dailyQuota: 0, rateLimitPerHour: 0 });
    const params = { prompt: "a boat", image: PNG.toString("base64") };
    jobId = gate.jobs.submit(user, { template: "img2img", params }, null).id;
    for (let i = 0; i < 40 && gate.db.getJob(jobId)?.status !== "completed"; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  after(async () => {
    await gate.close();
  });

  const get = (path: string, headers: Record<string, string> = {}) =>
    fetch(`${gate.url}/admin/api/jobs${path}`, { headers: { ...owner, ...headers } });

  it("lists input names without the picture data, and serves the picture", async () => {
    const { data } = (await get("").then((r) => r.json())) as {
      data: { jobs: Array<{ inputs: string[]; params: object; outputs: Array<{ mime: string }> }> };
    };
    assert.deepEqual(data.jobs[0].inputs, ["image"]);
    assert.equal(JSON.stringify(data).includes(PNG.toString("base64")), false);
    assert.equal(data.jobs[0].outputs[0].mime, "video/mp4");

    const picture = await get(`/${jobId}/inputs/image`);
    assert.equal(picture.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), PNG);
    for (const name of ["prompt", "constructor"]) assert.equal((await get(`/${jobId}/inputs/${name}`)).status, 404, name);
  });

  it("shows a small version in lists and keeps the original", async () => {
    const input = await get(`/${jobId}/inputs/image?size=small`);
    assert.deepEqual([input.status, input.headers.get("content-type")], [200, "image/webp"]);
    const big = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "navy" } }).png().toBuffer();
    writeFileSync(join(gate.env.outputsDir, jobId, "02_big.png"), big);
    gate.db.addOutput(jobId, "02_big.png", "image/png", big.length);
    const path = `/${jobId}/outputs/02_big.png`;
    const [one, two] = await Promise.all([get(`${path}?size=small`), get(`${path}?size=small`)]);
    const { width, height, format } = await sharp(Buffer.from(await one.arrayBuffer())).metadata();
    assert.deepEqual([width, height, format, two.status], [1280, 640, "webp", 200]);
    assert.deepEqual(Buffer.from(await (await get(path)).arrayBuffer()), big);
    writeFileSync(join(gate.env.outputsDir, jobId, "03_odd.png"), "not a picture");
    gate.db.addOutput(jobId, "03_odd.png", "image/png", 13);
    assert.equal(await (await get(`/${jobId}/outputs/03_odd.png?size=small`)).text(), "not a picture");
  });

  it("moves pictures out of jobs from earlier versions", () => {
    const path = join(tempDir(), "old.db");
    const first = openDatabase(path);
    const user = first.createUser({ name: "A", login: "a@github", dailyQuota: 0, rateLimitPerHour: 0 });
    const job = first.createJob({ userId: user.id, template: "studio-edit", params: {}, status: "completed", holdReason: null, idempotencyKey: null, promptPreview: "" });
    first.raw.prepare("UPDATE jobs SET params_json = ?").run(JSON.stringify({ prompt: 'say "_images": x', _images: { image: { mime: "image/png", width: 1, height: 1, base64: PNG.toString("base64") } } }));
    first.close();
    for (const round of [1, 2]) {
      const db = openDatabase(path);
      assert.deepEqual(db.getJob(job.id)?.params, { prompt: 'say "_images": x' }, `start ${round}`);
      const { image } = db.inputPictures(job.id);
      assert.deepEqual([image.mime, Buffer.from(image.bytes)], ["image/png", PNG]);
      db.close();
    }
  });

  it("serves results whole or in parts, so players can seek", async () => {
    const path = `/${jobId}/outputs/01_clip.mp4`;
    const whole = await get(path);
    assert.equal(whole.headers.get("content-type"), "video/mp4");
    assert.equal(await whole.text(), "0123456789");
    for (const [range, body, contentRange] of [
      ["bytes=2-4", "234", "bytes 2-4/10"],
      ["bytes=7-", "789", "bytes 7-9/10"],
      ["bytes=-2", "89", "bytes 8-9/10"],
    ]) {
      const part = await get(path, { range });
      assert.equal(part.status, 206, range);
      assert.equal(await part.text(), body);
      assert.equal(part.headers.get("content-range"), contentRange);
    }
    assert.equal((await get(path, { range: "bytes=50-" })).status, 416);
    assert.equal((await get(`/${jobId}/outputs/..%2F..%2Fconfig.json`)).status, 404);
  });

  it("knows media files by their extension", () => {
    assert.equal(mimeForFile("speech.WAV", "application/octet-stream"), "audio/wav");
    assert.equal(mimeForFile("model.glb", "image/png"), "model/gltf-binary");
    assert.equal(mimeForFile("notes.xyz", "text/plain"), "text/plain");
  });
});
