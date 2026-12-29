export const MODES = ["manual", "hours", "open", "closed"] as const;
export type Mode = (typeof MODES)[number];

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const JOB_STATUSES = [
  "pending",
  "approved",
  "running",
  "completed",
  "failed",
  "rejected",
  "cancelled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** "person" is for someone whose jobs always wait for the owner. */
export type HoldReason = "manual" | "hours" | "person" | null;

export interface TimeWindow {
  start: string;
  end: string;
}

export interface DaySchedule {
  mode: Mode;
  windows?: TimeWindow[];
  outside?: Mode;
}

export interface GateLimits {
  maxResolution: number;
  maxSteps: number;
  maxBatch: number;
  maxInputImageBytes: number;
  maxInputImagePixels: number;
  defaultDailyQuota: number;
  defaultRateLimitPerHour: number;
}

export interface GateConfigFile {
  timezone: string;
  override: Mode | null;
  schedule: Record<Weekday, DaySchedule>;
  limits: GateLimits;
}

export interface EnvConfig {
  host: string;
  port: number;
  comfyUrl: string;
  comfyuiPath: string;
  databasePath: string;
  workflowsDir: string;
  outputsDir: string;
  configPath: string;
  launchersPath: string;
  timezone: string;
  concurrency: number;
  jobTimeoutMs: number;
  /** The owner's name in a database from before the sign-in page existed. Keeps their earlier work theirs. */
  ownerLogin?: string;
  discordToken: string;
  discordOwnerId: string;
  discordChannelId: string;
  discordGuildId: string;
}

export interface UserRecord {
  id: string;
  name: string;
  /** "name@github" for people who sign in with GitHub. */
  login: string;
  discordId: string | null;
  dailyQuota: number;
  rateLimitPerHour: number;
  maxResolution: number | null;
  disabled: boolean;
  /** Their jobs wait for the owner's approval, also while the gate is open. */
  askFirst: boolean;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  keyPrefix: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface JobRecord {
  id: string;
  userId: string;
  template: string;
  params: Record<string, unknown>;
  status: JobStatus;
  holdReason: HoldReason;
  idempotencyKey: string | null;
  promptPreview: string;
  queuePosition: number;
  progress: number;
  progressLabel: string;
  comfyPromptId: string | null;
  error: string | null;
  rejectReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface JobOutputRecord {
  id: string;
  jobId: string;
  filename: string;
  mime: string;
  bytes: number;
}

export type ParamType = "string" | "integer" | "number" | "boolean" | "image";

export interface ParamSpec {
  type: ParamType;
  required?: boolean;
  default?: unknown;
  description?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  multipleOf?: number;
  enum?: Array<string | number>;
}

export interface ParamBinding {
  node: string;
  input: string;
}

export interface WorkflowManifest {
  name: string;
  title: string;
  description: string;
  workflow: string;
  enabled?: boolean;
  params: Record<string, ParamSpec>;
  bindings: Record<string, ParamBinding>;
  limits?: {
    widthParam?: string;
    heightParam?: string;
    stepsParam?: string;
    batchParam?: string;
    /** Raises the general limits for this template, for models that handle more. */
    maxResolution?: number;
    maxInputImagePixels?: number;
    /** For slow templates. Never shorter than JOB_TIMEOUT_MS. */
    timeoutMinutes?: number;
  };
}

export interface LoadedTemplate {
  manifest: WorkflowManifest;
  workflow: Record<string, ComfyNode>;
  enabled: boolean;
}

export interface ComfyNode {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface ComfyHealth {
  ok: boolean;
  url: string;
  queueRunning: number;
  queuePending: number;
  devices: Array<{ name: string; vramTotal?: number; vramFree?: number }>;
  error?: string;
}

export interface ComfyHistoryImage {
  filename: string;
  subfolder: string;
  type: string;
}

export interface ComfyClient {
  health(): Promise<ComfyHealth>;
  uploadImage(bytes: Buffer, filename: string, mime: string): Promise<string>;
  submit(workflow: Record<string, ComfyNode>, clientId: string, promptId: string): Promise<void>;
  waitForPrompt(
    promptId: string,
    clientId: string,
    timeoutMs: number,
    onProgress: (progress: number, label: string) => void,
    /** Ends the wait early, for a job that was cancelled. */
    stopped?: () => boolean,
  ): Promise<void>;
  historyImages(promptId: string): Promise<ComfyHistoryImage[]>;
  view(image: ComfyHistoryImage): Promise<{ bytes: Buffer; mime: string }>;
  /** Stops this one prompt, whether it is running or still in line. */
  cancel(promptId: string): Promise<void>;
  /** Asks ComfyUI to give back the graphics memory it holds. */
  free(): Promise<void>;
}
