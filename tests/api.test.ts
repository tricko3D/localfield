import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { startTestGate } from "./helpers.ts";

describe("agent API", () => {
  it("serves OpenAPI, template schemas, idempotent submit, and wait", async () => {
    const gate = await startTestGate();
    gate.config.setOverride("open");
    const user = gate.db.createUser({
      name: "Alice",
      login: "alice@github",
      dailyQuota: 20,
      rateLimitPerHour: 10,
    });
    const issued = gate.db.issueKey(user.id, "agent");
    const headers = {
      authorization: `Bearer ${issued.plaintext}`,
      "content-type": "application/json",
    };

    const spec = (await fetch(`${gate.url}/openapi.json`).then((r) => r.json())) as { openapi: string };
    assert.equal(spec.openapi, "3.1.0");

    const templates = (await fetch(`${gate.url}/v1/templates`, { headers }).then((r) => r.json())) as {
      data: { templates: Array<{ name: string; params: { prompt: { type: string }; steps: { max: number } } }> };
    };
    const txt = templates.data.templates.find((t) => t.name === "txt2img");
    assert.ok(txt);
    assert.equal(txt.params.prompt.type, "string");
    assert.equal(txt.params.steps.max, 40);

    const first = await fetch(`${gate.url}/v1/jobs`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "same-job" },
      body: JSON.stringify({ template: "txt2img", params: { prompt: "a lantern" } }),
    });
    const firstBody = (await first.json()) as { data: { job: { id: string } } };
    assert.equal(first.status, 201);
    const jobId = firstBody.data.job.id;

    const replay = await fetch(`${gate.url}/v1/jobs`, {
      method: "POST",
      headers: { ...headers, "idempotency-key": "same-job" },
      body: JSON.stringify({ template: "txt2img", params: { prompt: "ignored" } }),
    });
    const replayBody = (await replay.json()) as { data: { job: { id: string }; idempotentReplay: boolean } };
    assert.equal(replay.status, 200);
    assert.equal(replayBody.data.job.id, jobId);
    assert.equal(replayBody.data.idempotentReplay, true);

    const waited = (await fetch(`${gate.url}/v1/jobs/${jobId}/wait?timeout_ms=4000`, { headers }).then((r) => r.json())) as {
      data: { job: { status: string; outputs: unknown[] }; timedOut: boolean };
    };
    assert.equal(waited.data.job.status, "completed");
    assert.equal(waited.data.timedOut, false);
    assert.ok(waited.data.job.outputs.length >= 1);

    const raw = await fetch(`${gate.url}/v1/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ template: "txt2img", workflow: { "1": {} }, params: { prompt: "nope" } }),
    });
    const rawBody = (await raw.json()) as { error: { code: string } };
    assert.equal(raw.status, 400);
    assert.equal(rawBody.error.code, "VALIDATION_ERROR");

    await gate.close();
  });
});
