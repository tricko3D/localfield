import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { generateApiKey, hashApiKey, newId } from "./crypto.ts";
import type {
  ApiKeyRecord,
  HoldReason,
  JobOutputRecord,
  JobRecord,
  JobStatus,
  UserRecord,
} from "./types.ts";

export interface GateDb {
  raw: DatabaseSync;
  close(): void;
  getSetting(key: string): string | null;
  setSetting(key: string, value: string): void;
  listUsers(): UserRecord[];
  getUser(id: string): UserRecord | null;
  getUserByLogin(login: string): UserRecord | null;
  createUser(input: {
    name: string;
    login: string;
    discordId?: string | null;
    dailyQuota: number;
    rateLimitPerHour: number;
    maxResolution?: number | null;
  }): UserRecord;
  updateUser(
    id: string,
    patch: Partial<Pick<UserRecord, "name" | "discordId" | "dailyQuota" | "rateLimitPerHour" | "maxResolution" | "disabled" | "askFirst" | "login">>,
  ): UserRecord;
  issueKey(userId: string, label: string): { key: ApiKeyRecord; plaintext: string };
  listKeys(userId?: string): ApiKeyRecord[];
  getKey(id: string): ApiKeyRecord | null;
  findKeyByHash(hash: string): (ApiKeyRecord & { keyHash: string }) | null;
  revokeKey(id: string): void;
  touchKey(id: string): void;
  createJob(input: {
    userId: string;
    template: string;
    params: Record<string, unknown>;
    status: JobStatus;
    holdReason: HoldReason;
    idempotencyKey: string | null;
    promptPreview: string;
    images?: Record<string, InputPicture>;
  }): JobRecord;
  /** The pictures someone sent with a job. They have their own table, so listing jobs never reads them. */
  inputNames(jobId: string): string[];
  inputPictures(jobId: string): Record<string, InputPicture>;
  getJob(id: string): JobRecord | null;
  getJobByIdempotency(userId: string, key: string): JobRecord | null;
  listJobs(filter?: { userId?: string; status?: JobStatus | JobStatus[]; limit?: number; newestFirst?: boolean }): JobRecord[];
  updateJob(id: string, patch: Partial<JobRecord>): JobRecord;
  nextQueuePosition(): number;
  reorderJobs(ids: string[]): void;
  addOutput(jobId: string, filename: string, mime: string, bytes: number): JobOutputRecord;
  listOutputs(jobId: string): JobOutputRecord[];
  addLog(userId: string, jobId: string | null, event: string, detail: string): void;
  listLogs(filter?: { userId?: string; jobId?: string; limit?: number }): Array<{
    id: number;
    userId: string;
    jobId: string | null;
    event: string;
    detail: string;
    createdAt: string;
  }>;
  /** Cloud jobs wait in a line of their own, so they never hold up the GPU. */
  nextRunnableJob(cloud?: boolean): JobRecord | null;
  countJobs(...status: JobStatus[]): number;
  /** The waiting jobs the gate may start by itself: all of them when it is open, or those held for opening hours. */
  releasableJobs(open: boolean): string[];
  /** How many jobs each person has waiting, and when the newest was sent. Whoever waits longest comes first. */
  waitingByPerson(): Array<{ userId: string; count: number; newest: string }>;
  waitingJobs(userId: string, sentUntil: string): string[];
  countJobsSince(userId: string, iso: string): number;
  recordRateEvent(userId: string): void;
  countRateEventsSince(userId: string, iso: string): number;
  setTemplateEnabled(name: string, enabled: boolean): void;
  getTemplateEnabled(name: string): boolean | null;
}

export interface InputPicture {
  mime: string;
  bytes: Uint8Array;
}

/** Earlier versions kept each picture inside its job, which made every list of jobs read all of them. */
function moveInputPictures(raw: DatabaseSync): void {
  const old = raw.prepare(`SELECT id FROM jobs WHERE params_json LIKE '%"_images":%'`).all() as Array<{ id: string }>;
  if (!old.length) return;
  const read = raw.prepare("SELECT params_json FROM jobs WHERE id = ?");
  const add = raw.prepare("INSERT OR IGNORE INTO job_inputs(job_id, name, mime, bytes) VALUES (?, ?, ?, ?)");
  const save = raw.prepare("UPDATE jobs SET params_json = ? WHERE id = ?");
  raw.exec("BEGIN");
  try {
    for (const { id } of old) {
      const { _images, ...params } = JSON.parse((read.get(id) as { params_json: string }).params_json) as { _images?: Record<string, { mime: string; base64: string }> };
      for (const [name, picture] of Object.entries(_images ?? {})) add.run(id, name, picture.mime, Buffer.from(picture.base64, "base64"));
      save.run(JSON.stringify(params), id);
    }
    raw.exec("COMMIT");
  } catch (err) {
    raw.exec("ROLLBACK");
    throw err;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function asUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    login: String(row.login),
    discordId: row.discord_id == null ? null : String(row.discord_id),
    dailyQuota: Number(row.daily_quota),
    rateLimitPerHour: Number(row.rate_limit_per_hour),
    maxResolution: row.max_resolution == null ? null : Number(row.max_resolution),
    disabled: Boolean(row.disabled),
    askFirst: Boolean(row.ask_first),
    createdAt: String(row.created_at),
  };
}

function asJob(row: Record<string, unknown>): JobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    template: String(row.template),
    params: JSON.parse(String(row.params_json)) as Record<string, unknown>,
    status: row.status as JobStatus,
    holdReason: (row.hold_reason as HoldReason) ?? null,
    idempotencyKey: row.idempotency_key == null ? null : String(row.idempotency_key),
    promptPreview: String(row.prompt_preview ?? ""),
    queuePosition: Number(row.queue_position),
    progress: Number(row.progress),
    progressLabel: String(row.progress_label ?? ""),
    comfyPromptId: row.comfy_prompt_id == null ? null : String(row.comfy_prompt_id),
    error: row.error == null ? null : String(row.error),
    rejectReason: row.reject_reason == null ? null : String(row.reject_reason),
    createdAt: String(row.created_at),
    approvedAt: row.approved_at == null ? null : String(row.approved_at),
    startedAt: row.started_at == null ? null : String(row.started_at),
    finishedAt: row.finished_at == null ? null : String(row.finished_at),
  };
}

export function openDatabase(path: string): GateDb {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA journal_mode = WAL");
  raw.exec("PRAGMA foreign_keys = ON");
  const userColumns = raw.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
  if (userColumns.some((c) => c.name === "tailscale_login")) raw.exec("ALTER TABLE users RENAME COLUMN tailscale_login TO login");
  if (userColumns.length && !userColumns.some((c) => c.name === "ask_first")) raw.exec("ALTER TABLE users ADD COLUMN ask_first INTEGER NOT NULL DEFAULT 0");
  raw.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      login TEXT NOT NULL UNIQUE,
      discord_id TEXT,
      daily_quota INTEGER NOT NULL,
      rate_limit_per_hour INTEGER NOT NULL,
      max_resolution INTEGER,
      disabled INTEGER NOT NULL DEFAULT 0,
      ask_first INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      key_hash TEXT NOT NULL UNIQUE,
      key_prefix TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      template TEXT NOT NULL,
      params_json TEXT NOT NULL,
      status TEXT NOT NULL,
      hold_reason TEXT,
      idempotency_key TEXT,
      prompt_preview TEXT NOT NULL DEFAULT '',
      queue_position INTEGER NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      progress_label TEXT NOT NULL DEFAULT '',
      comfy_prompt_id TEXT,
      error TEXT,
      reject_reason TEXT,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS jobs_idempotency
      ON jobs(user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS jobs_by_status ON jobs(status, queue_position);
    CREATE INDEX IF NOT EXISTS jobs_by_age ON jobs(created_at);
    CREATE INDEX IF NOT EXISTS jobs_by_user ON jobs(user_id, created_at);
    CREATE TABLE IF NOT EXISTS job_inputs (
      job_id TEXT NOT NULL REFERENCES jobs(id),
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (job_id, name)
    );
    CREATE TABLE IF NOT EXISTS job_outputs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id),
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      job_id TEXT,
      event TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS template_state (
      name TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL
    );
  `);
  raw.exec("CREATE INDEX IF NOT EXISTS outputs_by_job ON job_outputs(job_id)");
  moveInputPictures(raw);

  const asKey = (row: Record<string, unknown>): ApiKeyRecord => ({
    id: String(row.id),
    userId: String(row.user_id),
    keyPrefix: String(row.key_prefix),
    label: String(row.label),
    createdAt: String(row.created_at),
    revokedAt: row.revoked_at == null ? null : String(row.revoked_at),
    lastUsedAt: row.last_used_at == null ? null : String(row.last_used_at),
  });

  const db: GateDb = {
    raw,
    close() {
      raw.close();
    },
    getSetting(key) {
      const row = raw.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
      return row?.value ?? null;
    },
    setSetting(key, value) {
      raw.prepare(
        "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(key, value);
    },
    listUsers() {
      return raw.prepare("SELECT * FROM users ORDER BY created_at ASC").all().map((r) => asUser(r as Record<string, unknown>));
    },
    getUser(id) {
      const row = raw.prepare("SELECT * FROM users WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      return row ? asUser(row) : null;
    },
    getUserByLogin(login) {
      const row = raw.prepare("SELECT * FROM users WHERE lower(login) = lower(?)").get(login) as
        | Record<string, unknown>
        | undefined;
      return row ? asUser(row) : null;
    },
    createUser(input) {
      const user: UserRecord = {
        id: newId("usr"),
        name: input.name,
        login: input.login,
        discordId: input.discordId ?? null,
        dailyQuota: input.dailyQuota,
        rateLimitPerHour: input.rateLimitPerHour,
        maxResolution: input.maxResolution ?? null,
        disabled: false,
        askFirst: false,
        createdAt: nowIso(),
      };
      raw.prepare(
        `INSERT INTO users(id, name, login, discord_id, daily_quota, rate_limit_per_hour, max_resolution, disabled, created_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      ).run(
        user.id,
        user.name,
        user.login,
        user.discordId,
        user.dailyQuota,
        user.rateLimitPerHour,
        user.maxResolution,
        user.createdAt,
      );
      return user;
    },
    updateUser(id, patch) {
      const current = db.getUser(id);
      if (!current) throw new Error(`Unknown user ${id}`);
      // A partial update leaves the fields it does not name as they were.
      const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
      const next = { ...current, ...given };
      raw.prepare(
        `UPDATE users SET name=?, login=?, discord_id=?, daily_quota=?, rate_limit_per_hour=?, max_resolution=?, disabled=?, ask_first=? WHERE id=?`,
      ).run(
        next.name,
        next.login,
        next.discordId,
        next.dailyQuota,
        next.rateLimitPerHour,
        next.maxResolution,
        next.disabled ? 1 : 0,
        next.askFirst ? 1 : 0,
        id,
      );
      return db.getUser(id)!;
    },
    issueKey(userId, label) {
      const generated = generateApiKey();
      const key: ApiKeyRecord = {
        id: newId("key"),
        userId,
        keyPrefix: generated.prefix,
        label,
        createdAt: nowIso(),
        revokedAt: null,
        lastUsedAt: null,
      };
      raw.prepare(
        "INSERT INTO api_keys(id, user_id, key_hash, key_prefix, label, created_at) VALUES(?, ?, ?, ?, ?, ?)",
      ).run(key.id, userId, generated.hash, generated.prefix, label, key.createdAt);
      return { key, plaintext: generated.plaintext };
    },
    listKeys(userId) {
      const rows = userId
        ? raw.prepare("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC").all(userId)
        : raw.prepare("SELECT * FROM api_keys ORDER BY created_at DESC").all();
      return rows.map((r) => asKey(r as Record<string, unknown>));
    },
    getKey(id) {
      const row = raw.prepare("SELECT * FROM api_keys WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      return row ? asKey(row) : null;
    },
    findKeyByHash(hash) {
      const row = raw.prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(hash) as Record<string, unknown> | undefined;
      if (!row) return null;
      return { ...asKey(row), keyHash: String(row.key_hash) };
    },
    revokeKey(id) {
      raw.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(nowIso(), id);
    },
    touchKey(id) {
      raw.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(nowIso(), id);
    },
    createJob(input) {
      const job: JobRecord = {
        id: newId("job"),
        userId: input.userId,
        template: input.template,
        params: input.params,
        status: input.status,
        holdReason: input.holdReason,
        idempotencyKey: input.idempotencyKey,
        promptPreview: input.promptPreview,
        queuePosition: db.nextQueuePosition(),
        progress: 0,
        progressLabel: "",
        comfyPromptId: null,
        error: null,
        rejectReason: null,
        createdAt: nowIso(),
        approvedAt: input.status === "approved" ? nowIso() : null,
        startedAt: null,
        finishedAt: input.status === "rejected" ? nowIso() : null,
      };
      raw.prepare(
        `INSERT INTO jobs(id, user_id, template, params_json, status, hold_reason, idempotency_key, prompt_preview, queue_position, progress, progress_label, created_at, approved_at, finished_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)`,
      ).run(
        job.id,
        job.userId,
        job.template,
        JSON.stringify(job.params),
        job.status,
        job.holdReason,
        job.idempotencyKey,
        job.promptPreview,
        job.queuePosition,
        job.createdAt,
        job.approvedAt,
        job.finishedAt,
      );
      for (const [name, picture] of Object.entries(input.images ?? {})) {
        raw.prepare("INSERT INTO job_inputs(job_id, name, mime, bytes) VALUES (?, ?, ?, ?)").run(job.id, name, picture.mime, picture.bytes);
      }
      return job;
    },
    inputNames: (jobId) => raw.prepare("SELECT name FROM job_inputs WHERE job_id = ? ORDER BY rowid").all(jobId).map((r) => String(r.name)),
    inputPictures(jobId) {
      const rows = raw.prepare("SELECT name, mime, bytes FROM job_inputs WHERE job_id = ? ORDER BY rowid").all(jobId) as unknown as Array<InputPicture & { name: string }>;
      return Object.fromEntries(rows.map(({ name, mime, bytes }) => [name, { mime, bytes }]));
    },
    getJob(id) {
      const row = raw.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Record<string, unknown> | undefined;
      return row ? asJob(row) : null;
    },
    getJobByIdempotency(userId, key) {
      const row = raw.prepare("SELECT * FROM jobs WHERE user_id = ? AND idempotency_key = ?").get(userId, key) as
        | Record<string, unknown>
        | undefined;
      return row ? asJob(row) : null;
    },
    listJobs(filter = {}) {
      const clauses: string[] = [];
      const args: Array<string | number> = [];
      if (filter.userId) {
        clauses.push("user_id = ?");
        args.push(filter.userId);
      }
      if (filter.status) {
        const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
        clauses.push(`status IN (${statuses.map(() => "?").join(",")})`);
        args.push(...statuses);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const limit = filter.limit ?? 200;
      const order = filter.newestFirst ? "created_at DESC, rowid DESC" : "queue_position ASC, created_at ASC";
      return raw
        .prepare(`SELECT * FROM jobs ${where} ORDER BY ${order} LIMIT ?`)
        .all(...args, limit)
        .map((r) => asJob(r as Record<string, unknown>));
    },
    nextRunnableJob(cloud = false) {
      const row = raw
        .prepare(
          `SELECT jobs.* FROM jobs JOIN users ON users.id = jobs.user_id
           WHERE jobs.status = 'approved' AND users.disabled = 0 AND (jobs.template LIKE 'openrouter-%') = ?
           ORDER BY jobs.queue_position ASC, jobs.created_at ASC LIMIT 1`,
        )
        .get(cloud ? 1 : 0) as Record<string, unknown> | undefined;
      return row ? asJob(row) : null;
    },
    countJobs(...status) {
      return Number((raw.prepare(`SELECT count(*) AS n FROM jobs WHERE status IN (${status.map(() => "?").join(",")})`).get(...status) as { n: number }).n);
    },
    releasableJobs(open) {
      return (raw
        .prepare(
          `SELECT jobs.id FROM jobs JOIN users ON users.id = jobs.user_id
           WHERE jobs.status = 'pending' AND users.ask_first = 0 AND (? OR jobs.hold_reason IN ('hours', 'person'))
           ORDER BY jobs.queue_position ASC, jobs.created_at ASC`,
        )
        .all(open ? 1 : 0) as Array<{ id: string }>).map((r) => r.id);
    },
    waitingByPerson() {
      return (raw
        .prepare("SELECT user_id AS userId, count(*) AS count, max(created_at) AS newest FROM jobs WHERE status = 'pending' GROUP BY user_id ORDER BY min(created_at)")
        .all() as Array<{ userId: string; count: number; newest: string }>).map((r) => ({ ...r }));
    },
    waitingJobs(userId, sentUntil) {
      return (raw.prepare("SELECT id FROM jobs WHERE status = 'pending' AND user_id = ? AND created_at <= ? ORDER BY queue_position ASC, created_at ASC").all(userId, sentUntil) as Array<{ id: string }>).map((r) => r.id);
    },
    updateJob(id, patch) {
      const current = db.getJob(id);
      if (!current) throw new Error(`Unknown job ${id}`);
      const next = { ...current, ...patch };
      raw.prepare(
        `UPDATE jobs SET status=?, hold_reason=?, queue_position=?, progress=?, progress_label=?, comfy_prompt_id=?, error=?, reject_reason=?, approved_at=?, started_at=?, finished_at=?, params_json=? WHERE id=?`,
      ).run(
        next.status,
        next.holdReason,
        next.queuePosition,
        next.progress,
        next.progressLabel,
        next.comfyPromptId,
        next.error,
        next.rejectReason,
        next.approvedAt,
        next.startedAt,
        next.finishedAt,
        JSON.stringify(next.params),
        id,
      );
      return db.getJob(id)!;
    },
    nextQueuePosition() {
      const row = raw.prepare("SELECT COALESCE(MAX(queue_position), 0) AS m FROM jobs").get() as { m: number };
      return Number(row.m) + 1;
    },
    reorderJobs(ids) {
      ids.forEach((id, index) => {
        raw.prepare("UPDATE jobs SET queue_position = ? WHERE id = ?").run(index + 1, id);
      });
    },
    addOutput(jobId, filename, mime, bytes) {
      const rec: JobOutputRecord = { id: newId("out"), jobId, filename, mime, bytes };
      raw.prepare("INSERT INTO job_outputs(id, job_id, filename, mime, bytes) VALUES(?, ?, ?, ?, ?)").run(
        rec.id,
        jobId,
        filename,
        mime,
        bytes,
      );
      return rec;
    },
    listOutputs(jobId) {
      return raw.prepare("SELECT * FROM job_outputs WHERE job_id = ?").all(jobId).map((r) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row.id),
          jobId: String(row.job_id),
          filename: String(row.filename),
          mime: String(row.mime),
          bytes: Number(row.bytes),
        };
      });
    },
    addLog(userId, jobId, event, detail) {
      raw.prepare("INSERT INTO job_logs(user_id, job_id, event, detail, created_at) VALUES(?, ?, ?, ?, ?)").run(
        userId,
        jobId,
        event,
        detail,
        nowIso(),
      );
    },
    listLogs(filter = {}) {
      const clauses: string[] = [];
      const args: Array<string | number> = [];
      if (filter.userId) {
        clauses.push("user_id = ?");
        args.push(filter.userId);
      }
      if (filter.jobId) {
        clauses.push("job_id = ?");
        args.push(filter.jobId);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      return raw
        .prepare(`SELECT * FROM job_logs ${where} ORDER BY id DESC LIMIT ?`)
        .all(...args, filter.limit ?? 200)
        .map((r) => {
          const row = r as Record<string, unknown>;
          return {
            id: Number(row.id),
            userId: String(row.user_id),
            jobId: row.job_id == null ? null : String(row.job_id),
            event: String(row.event),
            detail: String(row.detail),
            createdAt: String(row.created_at),
          };
        });
    },
    countJobsSince(userId, iso) {
      const row = raw
        .prepare("SELECT COUNT(*) AS c FROM jobs WHERE user_id = ? AND created_at >= ? AND status != 'rejected'")
        .get(userId, iso) as { c: number };
      return Number(row.c);
    },
    recordRateEvent(userId) {
      raw.prepare("INSERT INTO rate_events(user_id, created_at) VALUES(?, ?)").run(userId, nowIso());
    },
    countRateEventsSince(userId, iso) {
      const row = raw
        .prepare("SELECT COUNT(*) AS c FROM rate_events WHERE user_id = ? AND created_at >= ?")
        .get(userId, iso) as { c: number };
      return Number(row.c);
    },
    setTemplateEnabled(name, enabled) {
      raw.prepare(
        "INSERT INTO template_state(name, enabled) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET enabled = excluded.enabled",
      ).run(name, enabled ? 1 : 0);
    },
    getTemplateEnabled(name) {
      const row = raw.prepare("SELECT enabled FROM template_state WHERE name = ?").get(name) as { enabled: number } | undefined;
      return row ? Boolean(row.enabled) : null;
    },
  };

  return db;
}

export { hashApiKey };
