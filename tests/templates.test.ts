import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultGateConfig } from "../src/config.ts";
import { GateError } from "../src/errors.ts";
import { fileURLToPath } from "node:url";
import { loadTemplates, validateParams } from "../src/templates.ts";
import type { UserRecord } from "../src/types.ts";

const user: UserRecord = {
  id: "usr_test",
  name: "Alice",
  login: "alice@github",
  discordId: null,
  dailyQuota: 20,
  rateLimitPerHour: 10,
  maxResolution: null,
  disabled: false,
  askFirst: false,
  createdAt: new Date().toISOString(),
};

const png1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("template param validation", () => {
  const templates = loadTemplates(fileURLToPath(new URL("../workflows", import.meta.url)));
  const txt2img = templates.find((t) => t.manifest.name === "txt2img")!;
  const img2img = templates.find((t) => t.manifest.name === "img2img")!;
  const limits = defaultGateConfig().limits;

  it("accepts a valid txt2img payload and fills defaults", () => {
    const result = validateParams(txt2img, { prompt: "a lantern" }, limits, user);
    assert.equal(result.values.prompt, "a lantern");
    assert.equal(result.values.steps, 20);
    assert.equal(result.values.width, 1024);
    assert.equal(typeof result.values.seed, "number");
  });

  it("rejects unknown params, raw workflow fields, and out-of-range sliders", () => {
    assert.throws(
      () => validateParams(txt2img, { prompt: "x", workflow: {} }, limits, user),
      (err: unknown) => err instanceof GateError && err.code === "VALIDATION_ERROR",
    );
    assert.throws(
      () => validateParams(txt2img, { prompt: "x", sampler: "evil" }, limits, user),
      (err: unknown) => err instanceof GateError && /Unknown param/.test((err as Error).message),
    );
    assert.throws(
      () => validateParams(txt2img, { prompt: "x", steps: 99 }, limits, user),
      (err: unknown) => err instanceof GateError && /steps/.test((err as Error).message),
    );
    assert.throws(
      () => validateParams(txt2img, { prompt: "x", width: 2048 }, limits, user),
      (err: unknown) => err instanceof GateError,
    );
    assert.throws(
      () => validateParams(txt2img, { prompt: "x", width: 513 }, limits, user),
      (err: unknown) => err instanceof GateError && /multiple/.test((err as Error).message),
    );
  });

  it("requires declared params and validates input images", () => {
    assert.throws(
      () => validateParams(txt2img, {}, limits, user),
      (err: unknown) => err instanceof GateError && /prompt/.test((err as Error).message),
    );
    const ok = validateParams(
      img2img,
      { prompt: "watercolor", image: png1x1.toString("base64") },
      limits,
      user,
    );
    assert.equal(ok.images.image.width, 1);
    assert.throws(
      () => validateParams(img2img, { prompt: "x", image: "not-an-image" }, limits, user),
      (err: unknown) => err instanceof GateError,
    );
  });
});
