import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import sharp from "sharp";
import { nextPage } from "../web/src/next.ts";
import { createComfyClient, createMockComfy } from "../src/comfy.ts";
import { checkFrames, stillPicture } from "../src/images.ts";
import { createTickets } from "../src/user-api.ts";
import { startTestGate } from "./helpers.ts";

const SIZE = { width: 24, height: 16 };
const frame = (background: string) => sharp({ create: { ...SIZE, channels: 3, background } }).png().toBuffer();
const moving = async () => sharp(await Promise.all(["red", "blue", "lime"].map(frame)), { join: { animated: true } });
/** Marks a PNG as animated, with this many frames. */
const apng = (png: Buffer, frames: number) => {
  const chunk = Buffer.alloc(20);
  chunk.writeUInt32BE(8, 0);
  chunk.write("acTL", 4, "latin1");
  chunk.writeUInt32BE(frames, 8);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
};
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(done(), "took too long");
};

describe("animated pictures", () => {
  const formats = {
    gif: async () => (await moving()).gif().toBuffer(),
    webp: async () => (await moving()).webp({ lossless: true }).toBuffer(),
    apng: async () => apng(await frame("red"), 3),
  };
  for (const [name, make] of Object.entries(formats)) {
    it(`reach ComfyUI as one still frame: ${name}`, async () => {
      const sent: Buffer[] = [];
      const comfy = { ...createMockComfy(), uploadImage: async (bytes: Buffer, filename: string) => (sent.push(bytes), filename) };
      const gate = await startTestGate({ comfy });
      try {
        const user = gate.db.createUser({ name: "A", login: "a", dailyQuota: 0, rateLimitPerHour: 0 });
        const template = gate.jobs.templates().find((t) => t.manifest.name === "studio-upscale")!;
        const image = Object.entries(template.manifest.params).find(([, p]) => p.type === "image")![0];
        const bytes = await make();
        if (name !== "apng") assert.equal((await sharp(bytes).metadata()).pages, 3);
        const job = gate.jobs.submit(user, { template: template.manifest.name, params: { [image]: bytes.toString("base64") } }, null, { owner: true });
        await until(() => gate.db.getJob(job.id)!.status === "completed");
        assert.equal(sent.length, 1);
        assert.equal(sent[0].includes("acTL"), false);
        const { format, pages, width, height } = await sharp(sent[0]).metadata();
        assert.deepEqual({ format, pages, width, height }, { format: "png", pages: undefined, ...SIZE });
        assert.deepEqual([...(await sharp(sent[0]).removeAlpha().raw().toBuffer()).subarray(0, 3)], [255, 0, 0], "the first frame");
      } finally {
        await gate.close();
      }
    });
  }

  it("are refused at upload when their frames add up to too much", async () => {
    await checkFrames(await formats.gif());
    await checkFrames(await formats.webp());
    await checkFrames(await formats.apng());
    await assert.rejects(checkFrames(apng(await frame("red"), 1_000_000)), /too many frames/);
    const wide = await sharp({ create: { width: 9000, height: 3000, channels: 3, background: "red" } }).png().toBuffer();
    const pages = await Promise.all(["red", "blue", "lime", "white"].map((background) => sharp({ create: { width: 9000, height: 3000, channels: 3, background } }).png().toBuffer()));
    await checkFrames(wide);
    const joined = () => sharp(pages, { join: { animated: true } });
    await assert.rejects(checkFrames(await joined().gif({ effort: 1 }).toBuffer()), /too many frames/);
    await assert.rejects(checkFrames(await joined().webp({ effort: 0 }).toBuffer()), /too many frames/);
    await assert.rejects(checkFrames((await frame("red")).subarray(0, 30)), /damaged/);
  });

  it("keeps photos upright", async () => {
    const photo = await sharp(await frame("red")).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const { width, height } = await sharp(await stillPicture(photo)).metadata();
    assert.deepEqual([width, height], [SIZE.height, SIZE.width]);
  });
});

describe("cancelling", () => {
  const start = async (change: (comfy: ReturnType<typeof createMockComfy>, cancelled: string[]) => object) => {
    const cancelled: string[] = [];
    const comfy = createMockComfy();
    Object.assign(comfy, { cancel: async (id: string) => void cancelled.push(id) }, change(comfy, cancelled));
    const gate = await startTestGate({ comfy });
    const user = gate.db.createUser({ name: "A", login: "a", dailyQuota: 0, rateLimitPerHour: 0 });
    const send = async () => gate.jobs.submit(user, { template: "studio-upscale", params: { image: (await frame("red")).toString("base64") } }, null, { owner: true });
    return { gate, comfy, cancelled, send };
  };

  it("during the upload stops nobody else's work, and the job is never sent", async () => {
    let release = () => {};
    let uploading = false;
    const { gate, comfy, cancelled, send } = await start(() => ({ uploadImage: async (_: Buffer, name: string) => ((uploading = true), await new Promise<void>((r) => (release = r)), name) }));
    try {
      const job = await send();
      await until(() => uploading);
      await gate.jobs.cancel(job.id);
      release();
      await new Promise((r) => setTimeout(r, 200));
      assert.deepEqual([comfy.submitted.length, cancelled], [0, []]);
      assert.equal(gate.db.getJob(job.id)!.status, "cancelled");
    } finally {
      await gate.close();
    }
  });

  it("while it is being handed over still takes it out of ComfyUI", async () => {
    let release = () => {};
    let id = "";
    const { gate, cancelled, send } = await start(() => ({ submit: async (_w: unknown, _c: string, promptId: string) => ((id = promptId), await new Promise<void>((r) => (release = r))) }));
    try {
      const job = await send();
      await until(() => id !== "");
      await gate.jobs.cancel(job.id);
      release();
      await until(() => cancelled.length === 2);
      assert.deepEqual(cancelled, [id, id]);
      assert.equal(gate.db.getJob(job.id)!.status, "cancelled");
    } finally {
      await gate.close();
    }
  });

  it("while running stops only its own prompt, and the next job starts", async () => {
    let id = "";
    const waits: string[] = [];
    const { gate, cancelled, send } = await start(() => ({
      waitForPrompt: async (promptId: string, _c: string, _t: number, _p: unknown, stopped: () => boolean) => {
        waits.push(promptId);
        if (waits.length === 1) { id = promptId; while (!stopped()) await new Promise((r) => setTimeout(r, 10)); }
      },
    }));
    try {
      const job = await send();
      const next = await send();
      await until(() => id !== "");
      await gate.jobs.cancel(job.id);
      assert.deepEqual(cancelled, [id]);
      await until(() => gate.db.getJob(next.id)!.status === "completed");
      assert.equal(gate.db.getJob(job.id)!.status, "cancelled");
    } finally {
      await gate.close();
    }
  });

  it("always names the prompt when it talks to ComfyUI", async () => {
    for (const hasRoute of [true, false]) {
      const calls: Array<[string, unknown]> = [];
      const server = createServer(async (req, res) => {
        let body = "";
        for await (const part of req) body += part;
        calls.push([req.url!, JSON.parse(body)]);
        res.statusCode = req.url!.startsWith("/api/jobs/") && !hasRoute ? 404 : 200;
        res.end("{}");
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      await createComfyClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`).cancel("abc");
      server.close();
      assert.deepEqual(calls, [["/api/jobs/abc/cancel", {}], ...(hasRoute ? [] : [["/queue", { delete: ["abc"] }], ["/interrupt", { prompt_id: "abc" }]])]);
    }
  });
});

it("only goes to its own pages after signing in", () => {
  const next = (value: string) => nextPage(`?next=${value}`, "https://studio.example.com");
  assert.equal(next("/create/image?from=job:1#top"), "/create/image?from=job:1#top");
  for (const bad of ["/%09/evil.example", "//evil.example", "/%5Cevil.example", "https://evil.example/", "/%0A/evil.example", "javascript:alert(1)", "https://studio.example.com@evil.example"]) {
    const to = new URL(next(bad), "https://studio.example.com");
    assert.equal(to.origin, "https://studio.example.com", bad);
  }
  assert.equal(next("/.//evil.example"), "/evil.example");
  assert.equal(nextPage("", "https://studio.example.com"), "/studio");
});

it("one person's links never push out someone else's", () => {
  const tickets = createTickets();
  const theirs = tickets.add({ userId: "b", kind: "upload" });
  const first = tickets.add({ userId: "a", kind: "upload" });
  let last = "";
  for (let i = 0; i < 3000; i++) last = tickets.add({ userId: "a", kind: "upload" });
  assert.equal(tickets.get(theirs).userId, "b");
  assert.equal(tickets.get(last).userId, "a");
  assert.throws(() => tickets.get(first), /expired/);
});
