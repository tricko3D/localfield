import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { requireUnblocked } from "./http.ts";
import { GateError } from "./errors.ts";
import { evaluateMode, startOfLocalDayIso, submissionDisposition } from "./schedule.ts";
import { extensionForMime, inspectImage, stillPicture } from "./images.ts";
import { mimeForFile } from "./media.ts";
import { isRemote, REMOTE_TEMPLATES, type OpenRouter } from "./openrouter.ts";
import { applyTemplate, loadTemplates, promptPreview, validateParams } from "./templates.ts";
import { resolveImageRef } from "./uploads.ts";
import type { GateDb } from "./db.ts";
import type {
  ComfyClient,
  EnvConfig,
  GateConfigFile,
  JobRecord,
  LoadedTemplate,
  UserRecord,
} from "./types.ts";

export interface SubmitOptions {
  /** The owner's own jobs skip the gate mode and quotas. */
  owner?: boolean;
  /** Whether this caller may spend the owner's OpenRouter credit. */
  paid?: boolean;
}

const CLOUD_AT_ONCE = 3;

export interface JobService {
  templates(): LoadedTemplate[];
  reloadTemplates(): void;
  submit(user: UserRecord, body: { template?: unknown; params?: unknown; workflow?: unknown }, idempotencyKey: string | null, options?: SubmitOptions): JobRecord;
  approve(jobId: string): JobRecord;
  reject(jobId: string, reason: string): JobRecord;
  cancel(jobId: string): Promise<JobRecord>;
  reorder(ids: string[]): void;
  tickHours(): void;
  publicJob(job: JobRecord, includeParams?: boolean): Record<string, unknown>;
}

export function createJobService(opts: {
  db: GateDb;
  env: EnvConfig;
  getConfig: () => GateConfigFile;
  comfy: ComfyClient;
  cloud?: OpenRouter;
  onPending?: (job: JobRecord, user: UserRecord) => void;
  onStatus?: (job: JobRecord, user: UserRecord) => void;
}): JobService {
  let templates = loadTemplates(opts.env.workflowsDir, opts.db);

  const findTemplate = (name: string) => {
    const found = service.templates().find((t) => t.manifest.name === name);
    if (!found) throw new GateError("TEMPLATE_NOT_FOUND", `Unknown template '${name}'`, 404);
    return found;
  };

  const service: JobService = {
    templates() {
      return opts.cloud?.connected() ? [...templates, ...REMOTE_TEMPLATES] : templates;
    },
    reloadTemplates() {
      templates = loadTemplates(opts.env.workflowsDir, opts.db);
    },
    submit(sender, body, idempotencyKey, options = {}) {
      // Read again, because the owner may have changed this person's settings while the request was still arriving.
      const user = opts.db.getUser(sender.id);
      if (!user) throw new GateError("UNAUTHORIZED", "This account no longer exists", 401);
      requireUnblocked(user);
      if (body.workflow !== undefined) {
        throw new GateError("VALIDATION_ERROR", "Raw workflow JSON is not accepted. Send template + params.", 400);
      }
      if (typeof body.template !== "string" || !body.template) {
        throw new GateError("VALIDATION_ERROR", "template is required", 400, { field: "template" });
      }
      if (idempotencyKey) {
        const existing = opts.db.getJobByIdempotency(user.id, idempotencyKey);
        if (existing) return existing;
      }

      if (isRemote(body.template) && !options.paid) {
        throw new GateError("FORBIDDEN", options.owner ? "AI apps may not use OpenRouter yet. Turn it on in the dashboard under OpenRouter." : "Only the owner can use OpenRouter models", 403);
      }

      const config = opts.getConfig();
      const decision = evaluateMode(config);
      const disposition: ReturnType<typeof submissionDisposition> = options.owner
        ? submissionDisposition("open", true)
        : submissionDisposition(decision.effectiveMode, decision.inWindow, user.askFirst);
      if (!disposition.accept) {
        opts.db.addLog(user.id, null, "rejected_closed", decision.reason);
        throw new GateError("GATE_CLOSED", `The gate is closed. ${decision.reason}`, 403);
      }

      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      if (!options.owner && user.rateLimitPerHour > 0 && opts.db.countRateEventsSince(user.id, hourAgo) >= user.rateLimitPerHour) {
        throw new GateError("RATE_LIMITED", `Rate limit of ${user.rateLimitPerHour} jobs/hour exceeded`, 429);
      }
      const dayStart = startOfLocalDayIso(new Date(), config.timezone);
      if (!options.owner && user.dailyQuota > 0 && opts.db.countJobsSince(user.id, dayStart) >= user.dailyQuota) {
        throw new GateError("QUOTA_EXCEEDED", `Daily quota of ${user.dailyQuota} jobs exceeded`, 429);
      }

      const template = findTemplate(body.template);
      let params = body.params ?? {};
      if (typeof params === "object" && !Array.isArray(params)) {
        params = Object.fromEntries(
          Object.entries(params).map(([key, value]) => [
            key,
            template.manifest.params[key]?.type === "image" && typeof value === "string"
              ? resolveImageRef(opts.db, opts.env.outputsDir, user.id, value)
              : value,
          ]),
        );
      }
      const validated = validateParams(template, params, config.limits, user);
      const job = opts.db.createJob({
        userId: user.id,
        template: template.manifest.name,
        params: validated.values,
        images: validated.images,
        status: disposition.status,
        holdReason: disposition.holdReason,
        idempotencyKey,
        promptPreview: promptPreview(validated.values),
      });
      opts.db.recordRateEvent(user.id);
      opts.db.addLog(user.id, job.id, "submitted", `${job.status} via ${options.owner ? "owner" : decision.effectiveMode}`);
      if (job.status === "pending") opts.onPending?.(job, user);
      opts.onStatus?.(job, user);
      return job;
    },
    approve(jobId) {
      const job = opts.db.getJob(jobId);
      if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
      if (job.status !== "pending") throw new GateError("CONFLICT", `Job is ${job.status}, not pending`, 409);
      const updated = opts.db.updateJob(jobId, {
        status: "approved",
        holdReason: null,
        approvedAt: new Date().toISOString(),
      });
      opts.db.addLog(job.userId, job.id, "approved", "owner approved");
      const user = opts.db.getUser(job.userId);
      if (user) opts.onStatus?.(updated, user);
      return updated;
    },
    reject(jobId, reason) {
      const job = opts.db.getJob(jobId);
      if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
      if (job.status !== "pending" && job.status !== "approved") {
        throw new GateError("CONFLICT", `Job is ${job.status} and cannot be rejected`, 409);
      }
      const updated = opts.db.updateJob(jobId, {
        status: "rejected",
        rejectReason: reason || "Rejected by owner",
        finishedAt: new Date().toISOString(),
      });
      opts.db.addLog(job.userId, job.id, "rejected", reason || "Rejected by owner");
      const user = opts.db.getUser(job.userId);
      if (user) opts.onStatus?.(updated, user);
      return updated;
    },
    async cancel(jobId) {
      const job = opts.db.getJob(jobId);
      if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
      if (["completed", "failed", "rejected", "cancelled"].includes(job.status)) {
        throw new GateError("CONFLICT", `Job is already ${job.status}`, 409);
      }
      const updated = opts.db.updateJob(jobId, {
        status: "cancelled",
        finishedAt: new Date().toISOString(),
        error: "Cancelled",
      });
      opts.db.addLog(job.userId, job.id, "cancelled", "cancelled");
      // Marked first, so the worker sees it even if ComfyUI doesn't have this job yet.
      if (job.status === "running" && !isRemote(job.template) && job.comfyPromptId) await opts.comfy.cancel(job.comfyPromptId);
      const user = opts.db.getUser(job.userId);
      if (user) opts.onStatus?.(updated, user);
      return updated;
    },
    reorder(ids) {
      opts.db.reorderJobs(ids);
    },
    tickHours() {
      const config = opts.getConfig();
      const decision = evaluateMode(config);
      const open = decision.effectiveMode === "open";
      if (!open && (decision.effectiveMode !== "hours" || !decision.inWindow)) return;
      // Someone set to "Ask me" always waits for the owner. Once that is off, their jobs follow the gate again.
      for (const id of opts.db.releasableJobs(open)) service.approve(id);
    },
    publicJob(job, includeParams = false) {
      const outputs = opts.db.listOutputs(job.id).map((o) => ({
        filename: o.filename,
        mime: mimeForFile(o.filename, o.mime),
        bytes: o.bytes,
        url: `/v1/jobs/${job.id}/outputs/${encodeURIComponent(o.filename)}`,
      }));
      return {
        id: job.id,
        template: job.template,
        status: job.status,
        holdReason: job.holdReason,
        promptPreview: job.promptPreview,
        progress: job.progress,
        progressLabel: job.progressLabel,
        queuePosition: job.queuePosition,
        error: job.error,
        rejectReason: job.rejectReason,
        createdAt: job.createdAt,
        approvedAt: job.approvedAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        outputs,
        ...(includeParams ? { params: job.params } : {}),
      };
    },
  };

  return service;
}

export function requeueInterruptedJobs(db: GateDb): number {
  const interrupted = db.listJobs({ status: "running" });
  for (const job of interrupted) {
    if (job.template === "openrouter-image") {
      // Its answer is lost, and asking again would cost credit again.
      db.updateJob(job.id, { status: "failed", error: "LocalField restarted before OpenRouter answered. It may still have cost credit.", finishedAt: new Date().toISOString() });
      continue;
    }
    db.updateJob(job.id, { status: "approved", startedAt: null, progress: 0, progressLabel: "", ...(isRemote(job.template) ? {} : { comfyPromptId: null }) });
    db.addLog(job.userId, job.id, "requeued", "LocalField restarted while this job was running");
  }
  return interrupted.length;
}

export function startWorker(opts: {
  db: GateDb;
  env: EnvConfig;
  comfy: ComfyClient;
  cloud?: OpenRouter;
  jobs: JobService;
  onStatus?: (job: JobRecord, user: UserRecord) => void;
  /** True while a program outside ComfyUI has the graphics card. */
  cardTaken?: () => boolean;
}): { stop(): void } {
  let stopped = false;
  const active = { gpu: 0, cloud: 0 };

  const finish = (job: JobRecord, files: number, user: UserRecord | null) => {
    opts.db.updateJob(job.id, { status: "completed", progress: 100, progressLabel: "Completed", finishedAt: new Date().toISOString() });
    opts.db.addLog(job.userId, job.id, "completed", `${files} output(s)`);
    if (user) opts.onStatus?.(opts.db.getJob(job.id)!, user);
  };

  const runInCloud = async (job: JobRecord): Promise<number> => {
    const { files, cost } = await opts.cloud!.run(job, Object.values(opts.db.inputPictures(job.id)).map((i) => `data:${i.mime};base64,${Buffer.from(i.bytes).toString("base64")}`), {
      note: (id) => void opts.db.updateJob(job.id, { comfyPromptId: id }),
      progress: (progress, progressLabel) => {
        if (opts.db.getJob(job.id)?.status === "running") opts.db.updateJob(job.id, { progress, progressLabel });
      },
      stopped: () => stopped || opts.db.getJob(job.id)?.status === "cancelled",
    });
    if (cost !== null) {
      opts.db.addLog(job.userId, job.id, "openrouter", `Cost $${cost}`);
      opts.db.updateJob(job.id, { params: { ...job.params, cost } });
    }
    if (opts.db.getJob(job.id)?.status === "cancelled") return 0;
    const outDir = join(opts.env.outputsDir, job.id);
    mkdirSync(outDir, { recursive: true });
    for (const file of files) {
      const mime = file.mime || inspectImage(file.bytes).mime;
      const filename = file.mime ? file.filename : `${file.filename}.${extensionForMime(mime)}`;
      writeFileSync(join(outDir, filename), file.bytes);
      opts.db.addOutput(job.id, filename, mime, file.bytes.length);
    }
    return files.length;
  };

  const runOne = async (job: JobRecord, lane: keyof typeof active) => {
    active[lane] += 1;
    const cancelled = () => opts.db.getJob(job.id)?.status === "cancelled";
    const user = opts.db.getUser(job.userId);
    try {
      opts.db.updateJob(job.id, {
        status: "running",
        startedAt: new Date().toISOString(),
        progress: 1,
        progressLabel: "Starting",
      });
      if (user) opts.onStatus?.(opts.db.getJob(job.id)!, user);

      const template = opts.jobs.templates().find((t) => t.manifest.name === job.template);
      if (!template) throw new Error(`Template ${job.template} is no longer available`);

      if (lane === "cloud") {
        const made = await runInCloud(job);
        // On shutdown the job stays "running", and the next start picks the clip up again.
        if (stopped || opts.db.getJob(job.id)?.status === "cancelled") return;
        finish(job, made, user);
        return;
      }

      const images = opts.db.inputPictures(job.id);
      const uploaded: Record<string, string> = {};
      for (const [name, img] of Object.entries(images)) {
        const still = await stillPicture(Buffer.from(img.bytes));
        if (cancelled()) return;
        uploaded[name] = await opts.comfy.uploadImage(still, `${job.id}_${name}.png`, "image/png");
      }

      const workflow = applyTemplate(template, job.params, uploaded);
      const clientId = randomUUID();
      const promptId = randomUUID();
      if (cancelled()) return;
      opts.db.updateJob(job.id, { comfyPromptId: promptId, progressLabel: "Queued in ComfyUI" });
      await opts.comfy.submit(workflow, clientId, promptId);
      // Cancelled while it was being handed over, before ComfyUI knew it.
      if (cancelled()) return await opts.comfy.cancel(promptId);
      const timeoutMs = Math.max(opts.env.jobTimeoutMs, (template.manifest.limits?.timeoutMinutes ?? 0) * 60_000);
      await opts.comfy.waitForPrompt(promptId, clientId, timeoutMs, (progress, label) => {
        const current = opts.db.getJob(job.id);
        if (current?.status === "running") {
          opts.db.updateJob(job.id, { progress, progressLabel: label });
        }
      }, cancelled);
      if (cancelled()) return;

      const history = await opts.comfy.historyImages(promptId);
      const outDir = join(opts.env.outputsDir, job.id);
      mkdirSync(outDir, { recursive: true });
      let index = 0;
      for (const image of history) {
        const viewed = await opts.comfy.view(image);
        const filename = `${String(index + 1).padStart(2, "0")}_${image.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        writeFileSync(join(outDir, filename), viewed.bytes);
        opts.db.addOutput(job.id, filename, viewed.mime, viewed.bytes.length);
        index += 1;
      }

      if (!cancelled()) finish(job, index, user);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const current = opts.db.getJob(job.id);
      if (current && current.status !== "cancelled") {
        opts.db.updateJob(job.id, {
          status: "failed",
          error: message,
          finishedAt: new Date().toISOString(),
          progressLabel: "Failed",
        });
        opts.db.addLog(job.userId, job.id, "failed", message);
        if (user) opts.onStatus?.(opts.db.getJob(job.id)!, user);
      }
    } finally {
      active[lane] -= 1;
    }
  };

  const loop = async () => {
    while (!stopped) {
      try {
        opts.jobs.tickHours();
        const next =
          (active.gpu < opts.env.concurrency && !opts.cardTaken?.() && opts.db.nextRunnableJob()) ||
          (opts.cloud && active.cloud < CLOUD_AT_ONCE && opts.db.nextRunnableJob(true));
        if (next) {
          void runOne(next, isRemote(next.template) ? "cloud" : "gpu");
          continue;
        }
      } catch (err) {
        console.error("worker loop error", err);
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  };

  void loop();
  return {
    stop() {
      stopped = true;
    },
  };
}

export async function waitForJob(db: GateDb, jobId: string, timeoutMs: number): Promise<JobRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = db.getJob(jobId);
    if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
    if (["completed", "failed", "rejected", "cancelled"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 400));
  }
  const job = db.getJob(jobId);
  if (!job) throw new GateError("JOB_NOT_FOUND", "Job not found", 404);
  return job;
}
