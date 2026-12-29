import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { MODES, WEEKDAYS, type EnvConfig, type GateConfigFile, type Mode } from "./types.ts";

/** The timezone this PC is set to. */
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const windowSchema = z.object({
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
});

const daySchema = z.object({
  mode: z.enum(MODES),
  windows: z.array(windowSchema).optional(),
  outside: z.enum(MODES).optional(),
});

const configSchema = z.object({
  timezone: z.string().min(1),
  override: z.enum(MODES).nullable(),
  schedule: z.object({
    monday: daySchema,
    tuesday: daySchema,
    wednesday: daySchema,
    thursday: daySchema,
    friday: daySchema,
    saturday: daySchema,
    sunday: daySchema,
  }),
  limits: z.object({
    maxResolution: z.number().int().positive(),
    maxSteps: z.number().int().positive(),
    maxBatch: z.number().int().positive(),
    maxInputImageBytes: z.number().int().positive(),
    maxInputImagePixels: z.number().int().positive(),
    defaultDailyQuota: z.number().int().nonnegative(),
    defaultRateLimitPerHour: z.number().int().nonnegative(),
  }),
});

export function loadDotEnv(path = resolve(process.cwd(), ".env")): void {
  if (!existsSync(path)) return;
  const text = readFileSync(path, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function loadEnvConfig(): EnvConfig {
  loadDotEnv();
  return {
    host: process.env.HOST || "127.0.0.1",
    port: envInt("PORT", 8787),
    comfyUrl: (process.env.COMFY_URL || "http://127.0.0.1:8188").replace(/\/$/, ""),
    comfyuiPath: process.env.COMFYUI_PATH || "",
    databasePath: resolve(process.cwd(), process.env.DATABASE_PATH || "./data/gate.db"),
    workflowsDir: resolve(process.cwd(), process.env.WORKFLOWS_DIR || "./workflows"),
    outputsDir: resolve(process.cwd(), process.env.OUTPUTS_DIR || "./data/outputs"),
    configPath: resolve(process.cwd(), process.env.CONFIG_PATH || "./config.json"),
    launchersPath: resolve(process.cwd(), process.env.LAUNCHERS_PATH || "./launchers.json"),
    timezone: process.env.TIMEZONE || HERE,
    concurrency: Math.max(1, envInt("CONCURRENCY", 1)),
    jobTimeoutMs: envInt("JOB_TIMEOUT_MS", 600_000),
    ownerLogin: (process.env.OWNER_LOGIN || "").trim(),
    discordToken: process.env.DISCORD_TOKEN || "",
    discordOwnerId: process.env.DISCORD_OWNER_ID || "",
    discordChannelId: process.env.DISCORD_CHANNEL_ID || "",
    discordGuildId: process.env.DISCORD_GUILD_ID || "",
  };
}

export function defaultGateConfig(timezone = HERE): GateConfigFile {
  const weekday = {
    mode: "manual" as Mode,
    windows: [{ start: "18:00", end: "23:00" }],
    outside: "closed" as Mode,
  };
  return {
    timezone,
    override: null,
    schedule: {
      monday: { ...weekday, windows: [...weekday.windows] },
      tuesday: { ...weekday, windows: [...weekday.windows] },
      wednesday: { ...weekday, windows: [...weekday.windows] },
      thursday: { ...weekday, windows: [...weekday.windows] },
      friday: { ...weekday, windows: [...weekday.windows] },
      saturday: { mode: "open" },
      sunday: { mode: "open" },
    },
    limits: {
      maxResolution: 1024,
      maxSteps: 40,
      maxBatch: 1,
      maxInputImageBytes: 10 * 1024 * 1024,
      maxInputImagePixels: 1024 * 1024,
      defaultDailyQuota: 20,
      defaultRateLimitPerHour: 10,
    },
  };
}

export function parseGateConfig(raw: unknown): GateConfigFile {
  return configSchema.parse(raw);
}

export function loadGateConfig(path: string, timezoneFallback: string): GateConfigFile {
  if (!existsSync(path)) return defaultGateConfig(timezoneFallback);
  const parsed = parseGateConfig(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.timezone) parsed.timezone = timezoneFallback;
  return parsed;
}

export function isMode(value: string): value is Mode {
  return (MODES as readonly string[]).includes(value);
}

export function isWeekday(value: string): value is (typeof WEEKDAYS)[number] {
  return (WEEKDAYS as readonly string[]).includes(value);
}
