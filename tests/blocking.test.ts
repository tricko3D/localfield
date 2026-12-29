import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ownerHeaders, startTestGate } from "./helpers.ts";
import type { UserRecord } from "../src/types.ts";

interface Reply {
  status: number;
  code?: string;
  message?: string;
  data: { job: { id: string; status: string }; user: { blocked: boolean } };
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("blocking a user", () => {
  let gate: Awaited<ReturnType<typeof startTestGate>>;
  let user: UserRecord;
  let headers: Record<string, string>;

  before(async () => {
    gate = await startTestGate();
    user = gate.db.createUser({ name: "Alice", login: "alice@github", dailyQuota: 0, rateLimitPerHour: 0 });
    headers = {
      ...(await ownerHeaders(gate)),
      authorization: `Bearer ${gate.db.issueKey(user.id, "test").plaintext}`,
      "content-type": "application/json",
    };
  });
  beforeEach(() => {
    gate.config.setOverride("open");
    gate.db.updateUser(user.id, { disabled: false, dailyQuota: 0, rateLimitPerHour: 0 });
  });
  after(async () => {
    await gate.close();
  });

  const call = async (path: string, init: RequestInit = {}): Promise<Reply> => {
    const res = await fetch(`${gate.url}${path}`, { headers, ...init });
    const body = (await res.json()) as { data: Reply["data"]; error?: { code: string; message: string } };
    return { status: res.status, code: body.error?.code, message: body.error?.message, data: body.data };
  };
  const submit = () =>
    call("/v1/jobs", { method: "POST", body: JSON.stringify({ template: "txt2img", params: { prompt: "a lantern" } }) });
  const patch = (body: unknown) => call(`/admin/api/users/${user.id}`, { method: "PATCH", body: JSON.stringify(body) });
  const finished = async (id: string) => (await call(`/v1/jobs/${id}/wait?timeout_ms=4000`)).data.job.status;

  it("refuses new jobs and uploads but keeps finished files, key and limits", async () => {
    const done = (await submit()).data.job.id;
    assert.equal(await finished(done), "completed");
    await patch({ dailyQuota: 7, rateLimitPerHour: 3 });
    const keysBefore = gate.db.listKeys(user.id);

    assert.equal((await patch({ disabled: true })).status, 200);
    const refused = await submit();
    assert.equal(refused.status, 403);
    assert.equal(refused.code, "USER_BLOCKED");
    assert.match(refused.message ?? "", /owner has blocked you/);
    assert.equal((await call("/v1/uploads", { method: "POST", body: PNG })).code, "USER_BLOCKED");
    assert.equal((await call("/v1/me")).data.user.blocked, true);
    assert.equal((await call(`/v1/jobs/${done}/outputs`)).status, 200);

    const blocked = gate.db.getUser(user.id);
    assert.equal(blocked?.dailyQuota, 7);
    assert.equal(blocked?.rateLimitPerHour, 3);
    assert.deepEqual(
      gate.db.listKeys(user.id).map((k) => [k.id, k.revokedAt]),
      keysBefore.map((k) => [k.id, null]),
    );

    await patch({ disabled: false, dailyQuota: 0, rateLimitPerHour: 0 });
    assert.equal((await submit()).status, 201);
  });

  it("holds a blocked user's waiting jobs without holding up anyone else", async () => {
    gate.config.setOverride("manual");
    const held = (await submit()).data.job.id;
    await patch({ disabled: true });
    gate.jobs.approve(held);

    const other = gate.db.createUser({ name: "Bob", login: "bob@github", dailyQuota: 0, rateLimitPerHour: 0 });
    const later = gate.jobs.submit(other, { template: "txt2img", params: { prompt: "a boat" } }, null);
    gate.jobs.approve(later.id);
    for (let i = 0; i < 40 && gate.db.getJob(later.id)?.status !== "completed"; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(gate.db.getJob(later.id)?.status, "completed");
    assert.equal(gate.db.getJob(held)?.status, "approved");

    await patch({ disabled: false });
    assert.equal(await finished(held), "completed");
  });

  it("treats a limit of 0 as unlimited and refuses limits that are not whole numbers", async () => {
    await patch({ dailyQuota: 1, rateLimitPerHour: 1 });
    assert.equal((await submit()).code, "RATE_LIMITED");
    await patch({ dailyQuota: 0, rateLimitPerHour: 0 });
    assert.equal((await submit()).status, 201);
    for (const bad of [-1, 1.5, "", null]) {
      assert.equal((await patch({ dailyQuota: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal(gate.db.getUser(user.id)?.dailyQuota, 0);
  });

  it("lists the newest jobs first in the history", async () => {
    const newest = (await submit()).data.job.id;
    assert.equal(await finished(newest), "completed");
    const res = await fetch(`${gate.url}/admin/api/jobs`, { headers });
    const body = (await res.json()) as { data: { jobs: Array<{ id: string }> } };
    assert.equal(body.data.jobs[0].id, newest);
  });
});
