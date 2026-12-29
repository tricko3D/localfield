import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { openDatabase } from "../src/db.ts";
import { requeueInterruptedJobs } from "../src/jobs.ts";
import { tempDir } from "./helpers.ts";

it("keeps the queue across a restart and runs the interrupted job again first", () => {
  const path = join(tempDir(), "gate.db");
  const before = openDatabase(path);
  const user = before.createUser({ name: "Alice", login: "alice@github", dailyQuota: 0, rateLimitPerHour: 0 });
  const add = (status: "approved" | "pending", promptPreview: string) =>
    before.createJob({ userId: user.id, template: "txt2img", params: {}, status, holdReason: null, idempotencyKey: null, promptPreview });
  const interrupted = add("approved", "first");
  const next = add("approved", "second");
  const pending = add("pending", "third");
  before.updateJob(interrupted.id, { status: "running", progress: 60, startedAt: new Date().toISOString() });
  before.close();

  const after = openDatabase(path);
  assert.equal(requeueInterruptedJobs(after), 1);
  assert.equal(after.nextRunnableJob()?.id, interrupted.id);
  assert.equal(after.getJob(interrupted.id)?.progress, 0);
  assert.equal(after.getJob(next.id)?.status, "approved");
  assert.equal(after.getJob(pending.id)?.status, "pending");
  after.close();
});
