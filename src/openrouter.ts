import { createHash, randomBytes } from "node:crypto";
import type { GateDb } from "./db.ts";
import { GateError } from "./errors.ts";
import type { JobRecord, LoadedTemplate, ParamSpec } from "./types.ts";

const SITE = "https://openrouter.ai";
const SIGN_IN_MS = 10 * 60_000;
const MODELS_MS = 60 * 60_000;
const KEY = "openrouter.key";
const APPS = "openrouter.apps";
/** Prefilled on OpenRouter's page, where the owner can change it. */
const SUGGESTED_LIMIT_USD = "10";
/** One attempt at a picture. Clips are polled instead. */
const PICTURE_MS = 10 * 60_000;
const CLIP_MS = 40 * 60_000;

export const REMOTE_PREFIX = "openrouter-";
export const isRemote = (template: string) => template.startsWith(REMOTE_PREFIX);

export interface CloudModel {
  id: string;
  name: string;
  kind: "image" | "video";
  shapes: string[];
  sizes: string[];
  seconds: number[];
  /** How many input pictures it takes. For video, whether it takes a first frame. */
  pictures: { min: number; max: number };
  sound: boolean;
}

export interface RemoteResult {
  files: Array<{ filename: string; mime: string; bytes: Buffer }>;
  cost: number | null;
}

const text = (spec: Partial<ParamSpec> = {}): ParamSpec => ({ type: "string", maxLength: 60, ...spec });
const picture: ParamSpec = { type: "image" };
const template = (name: string, title: string, params: Record<string, ParamSpec>): LoadedTemplate => ({
  manifest: {
    name: REMOTE_PREFIX + name, title, description: "Runs on OpenRouter and costs credit.", workflow: "", bindings: {},
    params: { model: text({ required: true, maxLength: 200 }), prompt: text({ required: true, maxLength: 4000 }), shape: text(), size: text(), ...params },
    limits: { maxResolution: 2048, maxInputImagePixels: 4_194_304 },
  },
  workflow: {},
  enabled: true,
});
/** Cloud jobs are described like local ones, so checks, history and the dashboard treat them the same. */
export const REMOTE_TEMPLATES: LoadedTemplate[] = [
  template("image", "OpenRouter picture", { image: picture, image2: picture, image3: picture }),
  template("video", "OpenRouter video", { image: picture, seconds: { type: "integer", min: 1, max: 60 }, sound: { type: "boolean" } }),
];

const range = (n: any) => ({ min: Number(n?.min ?? 0), max: Number(n?.max ?? 0) });

function imageModel(m: any): CloudModel | null {
  // Vector models answer with SVG, which can carry scripts.
  if (/vector/.test(m.id) || !m.architecture?.input_modalities?.includes("text")) return null;
  const p = m.supported_parameters ?? {};
  return { id: m.id, name: m.name, kind: "image", shapes: p.aspect_ratio?.values ?? [], sizes: p.resolution?.values ?? [], seconds: [], pictures: range(p.input_references), sound: false };
}

function videoModel(m: any): CloudModel | null {
  const needs: string[] = m.required_input_modalities ?? [];
  const makesClips = m.supported_durations?.length && (!m.supported_tasks || m.supported_tasks.includes("generate"));
  if (!makesClips || needs.includes("audio") || needs.includes("video")) return null;
  const frame = m.supported_frame_images?.includes("first_frame") ? 1 : 0;
  return {
    id: m.id, name: m.name, kind: "video", shapes: m.supported_aspect_ratios ?? [], sizes: m.supported_resolutions ?? [],
    seconds: m.supported_durations.filter((s: number) => s > 0).sort((a: number, b: number) => a - b),
    pictures: { min: needs.includes("image") ? 1 : 0, max: frame }, sound: Boolean(m.generate_audio),
  };
}

export function createOpenRouter(db: GateDb, site = SITE, pollMs = 5000) {
  const signIns = new Map<string, { verifier: string; back: string; expires: number }>();
  let cached: { at: number; models: CloudModel[] } | null = null;

  const key = () => db.getSetting(KEY) || null;
  async function request(path: string, init: RequestInit = {}, using = key()): Promise<Response> {
    const res = await fetch(`${site}/api/v1${path}`, {
      signal: AbortSignal.timeout(60_000),
      ...init,
      headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(using ? { authorization: `Bearer ${using}` } : {}), ...(init.headers as object) },
    }).catch((err: Error) => {
      throw new GateError("OPENROUTER", err.name === "TimeoutError" ? "OpenRouter took too long to answer" : "OpenRouter can't be reached. Check this PC's internet connection.", 502);
    });
    if (res.ok) return res;
    const reply = (await res.json().catch(() => null)) as { error?: { message?: unknown } | string } | null;
    const detail = typeof reply?.error === "string" ? reply.error : reply?.error?.message;
    const reason =
      res.status === 401 ? "OpenRouter no longer accepts this connection. Connect again in the dashboard."
      : res.status === 402 ? "OpenRouter says there isn't enough credit, or the key's limit is reached."
      : `OpenRouter: ${typeof detail === "string" ? detail.slice(0, 400) : `HTTP ${res.status}`}`;
    throw new GateError("OPENROUTER", reason, 502);
  }
  const json = async (path: string, init?: RequestInit, using?: string | null) => (await request(path, init, using)).json() as Promise<any>;

  const account = async (using = key()) => {
    const { data } = await json("/key", {}, using);
    return { used: Number(data.usage ?? 0), limit: data.limit as number | null, left: data.limit_remaining as number | null, expires: (data.expires_at ?? null) as string | null };
  };
  const connect = async (value: string) => {
    await account(value);
    db.setSetting(KEY, value);
  };

  return {
    connected: () => Boolean(key()),
    account,
    /** Whether connected AI apps may spend the owner's credit, or only the website. */
    appsAllowed: () => db.getSetting(APPS) === "1",
    allowApps: (allow: boolean) => db.setSetting(APPS, allow ? "1" : ""),
    disconnect: () => db.setSetting(KEY, ""),

    /** Without a callback, OpenRouter shows a code for the owner to paste. */
    startSignIn(back: string, callback?: string) {
      for (const [id, s] of signIns) if (s.expires < Date.now()) signIns.delete(id);
      const [state, verifier] = [randomBytes(24).toString("base64url"), randomBytes(48).toString("base64url")];
      signIns.set(state, { verifier, back, expires: Date.now() + SIGN_IN_MS });
      const query = new URLSearchParams({
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", limit: SUGGESTED_LIMIT_USD,
        ...(callback ? { callback_url: callback, state } : {}),
      });
      return { url: `${site}/auth?${query}`, state, paste: !callback };
    },
    async finishSignIn(state: string, code: string): Promise<string> {
      const started = signIns.get(state);
      signIns.delete(state);
      if (!started || started.expires < Date.now()) throw new GateError("VALIDATION_ERROR", "This sign-in has expired. Start again from the dashboard.", 400);
      const reply = await json("/auth/keys", { method: "POST", body: JSON.stringify({ code, code_verifier: started.verifier, code_challenge_method: "S256" }) }, null);
      if (typeof reply.key !== "string") throw new GateError("OPENROUTER", "OpenRouter didn't return a key", 502);
      await connect(reply.key);
      return started.back;
    },
    async useKey(value: unknown) {
      if (typeof value !== "string" || !/^sk-or-[\w-]{10,200}$/.test(value.trim())) throw new GateError("VALIDATION_ERROR", "OpenRouter keys start with sk-or-", 400);
      await connect(value.trim());
    },

    async models(): Promise<CloudModel[]> {
      if (cached && Date.now() - cached.at < MODELS_MS) return cached.models;
      const [images, videos] = await Promise.all([json("/images/models", {}, null), json("/videos/models", {}, null)]);
      const models = [...images.data.map(imageModel), ...videos.data.map(videoModel)].filter((m): m is CloudModel => Boolean(m));
      cached = { at: Date.now(), models };
      return models;
    },

    /** Makes one job's files. `note` keeps the clip's id, so a restart continues it instead of paying twice. */
    async run(job: JobRecord, pictures: string[], hooks: { note(id: string): void; progress(percent: number, label: string): void; stopped(): boolean }): Promise<RemoteResult> {
      const p = job.params as { model: string; prompt: string; shape?: string; size?: string; seconds?: number; sound?: boolean };
      const urls = pictures.map((url) => ({ type: "image_url", image_url: { url } }));
      const shared = { model: p.model, prompt: p.prompt, ...(p.shape ? { aspect_ratio: p.shape } : {}), ...(p.size ? { resolution: p.size } : {}) };
      if (job.template === "openrouter-image") {
        hooks.progress(10, "Waiting for OpenRouter");
        const reply = await json("/images", { method: "POST", signal: AbortSignal.timeout(PICTURE_MS), body: JSON.stringify({ ...shared, ...(urls.length ? { input_references: urls } : {}) }) });
        const files = (reply.data as Array<{ b64_json: string }>).map((d, i) => ({ filename: `picture_${i + 1}`, mime: "", bytes: Buffer.from(d.b64_json, "base64") }));
        return { files, cost: reply.usage?.cost ?? null };
      }
      let id = job.comfyPromptId;
      if (!id) {
        const body = { ...shared, ...(p.seconds ? { duration: p.seconds } : {}), ...(p.sound === undefined ? {} : { generate_audio: p.sound }), ...(urls[0] ? { frame_images: [{ ...urls[0], frame_type: "first_frame" }] } : {}) };
        id = String((await json("/videos", { method: "POST", headers: { "idempotency-key": job.id }, body: JSON.stringify(body) })).id);
        hooks.note(id);
      }
      const deadline = Date.now() + CLIP_MS;
      for (let misses = 0; ; ) {
        if (hooks.stopped()) return { files: [], cost: null };
        if (Date.now() > deadline) throw new GateError("OPENROUTER", "OpenRouter took longer than 40 minutes. Check the clip in your OpenRouter activity.", 504);
        try {
          const state = await json(`/videos/${encodeURIComponent(id)}`);
          misses = 0;
          if (state.status === "completed") {
            const file = await request(`/videos/${encodeURIComponent(id)}/content?index=0`, { signal: AbortSignal.timeout(PICTURE_MS) });
            return { files: [{ filename: "clip.mp4", mime: "video/mp4", bytes: Buffer.from(await file.arrayBuffer()) }], cost: state.usage?.cost ?? null };
          }
          if (["failed", "cancelled", "expired"].includes(state.status)) throw new GateError("OPENROUTER_FAILED", `OpenRouter: ${state.error ?? state.status}`, 502);
          hooks.progress(Math.max(5, Number(state.progress ?? 0)), state.status === "pending" ? "In line at OpenRouter" : "Making the clip at OpenRouter");
        } catch (err) {
          // The clip is already paid for, so a short network drop must not lose it.
          if ((err as GateError).code === "OPENROUTER_FAILED" || ++misses >= 12) throw err;
        }
        await new Promise((r) => setTimeout(r, pollMs));
      }
    },
  };
}

export type OpenRouter = ReturnType<typeof createOpenRouter>;
