import { z } from "zod";
import { GateError } from "./errors.ts";
import { APPS, CINEMA, MOTIONS, SECONDS, SHAPES, TONES, VOICES } from "./presets.ts";
import type { CastMember } from "./cast.ts";

const names = <T extends object>(choices: T) => z.enum(Object.keys(choices) as [keyof T & string, ...(keyof T & string)[]]);
const prompt = z.string().trim().min(1).max(3000);
const count = z.number().int().min(1).max(4).default(1);
const picture = z.string().min(1);
const shape = names(SHAPES).default("16:9");
const seed = z.number().int().min(0).max(2147483647).optional();

/** Runs the same request on an OpenRouter model instead of the local one. It costs credit. */
const cloud = z.object({ model: z.string().min(1).max(200), shape: z.string().max(20).optional(), size: z.string().max(20).optional(), seconds: z.number().int().min(1).max(60).optional(), sound: z.boolean().optional() }).optional();

/** One request from the web app or an MCP tool. It names a tool and choices, never a workflow. */
export const createSchema = z.discriminatedUnion("tool", [
  z.object({ tool: z.literal("image"), prompt, shape, count, seed, character: z.string().optional(), cinema: z.record(z.string(), z.string()).default({}), cloud }),
  z.object({ tool: z.literal("edit"), prompt, count, seed, pictures: z.array(picture).min(1).max(3), cloud }),
  z.object({ tool: z.literal("app"), app: z.string(), pictures: z.array(picture).min(1).max(3), option: z.string().optional(), text: z.string().trim().max(400).default(""), shape }),
  z.object({ tool: z.literal("video"), prompt, seed, picture: picture.optional(), motion: names(MOTIONS).optional(), seconds: names(SECONDS).default("3"), tall: z.boolean().default(false), quality: z.enum(["draft", "full"]).default("draft"), cloud }),
  z.object({ tool: z.literal("voice"), text: z.string().trim().min(1).max(1500), voice: names(VOICES).default("Female"), tone: z.enum(TONES).default("normal"), seed }),
  z.object({ tool: z.literal("3d"), picture, detail: z.enum(["draft", "high"]).default("draft"), seed }),
  z.object({ tool: z.literal("cutout"), picture }),
  z.object({ tool: z.literal("enlarge"), picture, times: z.union([z.literal(2), z.literal(4)]).default(2) }),
]);

export interface PlannedJob {
  template: string;
  params: Record<string, unknown>;
}

const wrong = (message: string) => new GateError("VALIDATION_ERROR", message, 400);
const refs = (pictures: string[]) => Object.fromEntries(pictures.map((p, i) => [i ? `image${i + 1}` : "image", p]));
const size = (name: string) => ({ width: SHAPES[name][0], height: SHAPES[name][1] });

type Cloud = NonNullable<z.infer<typeof cloud>>;
function inCloud(kind: "image" | "video", { model, shape: ratio, size: detail, seconds, sound }: Cloud, prompt: string, pictures: string[], times = 1): PlannedJob[] {
  const clip = kind === "video" ? { ...(seconds ? { seconds } : {}), ...(sound === undefined ? {} : { sound }) } : {};
  const params = { model, prompt, ...(ratio ? { shape: ratio } : {}), ...(detail ? { size: detail } : {}), ...clip, ...refs(pictures) };
  return Array.from({ length: times }, () => ({ template: `openrouter-${kind}`, params }));
}

/** Turns a request into the jobs that carry it out. */
export function planJobs(body: unknown, cast: CastMember[]): PlannedJob[] {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw wrong(`${issue.path.join(".") || "request"}: ${issue.message}`);
  }
  const r = parsed.data;
  const seeded = (offset = 0) => ("seed" in r && r.seed !== undefined ? { seed: (r.seed + offset) % 2147483648 } : {});

  if (r.tool === "image") {
    const look = Object.entries(r.cinema).map(([key, choice]) => {
      const text = CINEMA[key]?.choices[choice];
      if (!text) throw wrong(`Unknown ${key} choice '${choice}'`);
      return text;
    });
    const member = r.character ? cast.find((m) => m.id === r.character || m.name.toLowerCase() === r.character!.toLowerCase()) : undefined;
    if (r.character && !member) throw wrong(`Unknown character '${r.character}'`);
    const intro = member && `The person or character in the reference pictures${member.look ? ` (${member.look})` : ""}, with the same face and features.`;
    const text = [intro, r.prompt, look.join(", ")].filter(Boolean).join(" ");
    const pictures = Array.from({ length: member?.images ?? 0 }, (_, i) => `cast:${member!.id}/${i}`);
    if (r.cloud) return inCloud("image", r.cloud, text, pictures, r.count);
    const params = {
      prompt: text,
      ...size(r.shape),
      ...(member ? refs(pictures) : {}),
    };
    return Array.from({ length: r.count }, (_, i) => ({ template: member ? "studio-scene" : "studio-image", params: { ...params, ...seeded(i) } }));
  }
  if (r.tool === "edit") {
    if (r.cloud) return inCloud("image", r.cloud, r.prompt, r.pictures, r.count);
    return Array.from({ length: r.count }, (_, i) => ({ template: "studio-edit", params: { prompt: r.prompt, ...refs(r.pictures), ...seeded(i) } }));
  }
  if (r.tool === "app") {
    const app = APPS.find((a) => a.id === r.app);
    if (!app) throw wrong(`Unknown app '${r.app}'`);
    if (r.pictures.length !== app.pictures.length) throw wrong(`${app.name} needs: ${app.pictures.join(", ")}`);
    const option = r.option ?? app.options?.[0] ?? "";
    if (app.options && !app.options.includes(option)) throw wrong(`option must be one of: ${app.options.join("; ")}`);
    if (app.text && !app.text.optional && !r.text) throw wrong(`${app.name} needs text: ${app.text.label}`);
    const pick = app.shape === "pick";
    return app.prompts(option, r.text).map((text) => ({
      template: pick ? "studio-scene" : "studio-edit",
      params: { prompt: text, ...refs(r.pictures), ...(pick ? size(r.shape) : {}) },
    }));
  }
  if (r.tool === "video") {
    const text = [r.prompt, r.motion && MOTIONS[r.motion]].filter(Boolean).join(", ");
    if (r.cloud) return inCloud("video", r.cloud, text, r.picture ? [r.picture] : []);
    const [long, short] = r.quality === "full" ? [1280, 704] : [832, 480];
    return [{
      template: "studio-video",
      params: {
        prompt: text,
        ...(r.picture ? { image: r.picture } : {}),
        width: r.tall ? short : long, height: r.tall ? long : short, length: SECONDS[r.seconds], ...seeded(),
      },
    }];
  }
  if (r.tool === "voice") {
    return [{ template: "text-to-speech", params: { text: r.text, voice: VOICES[r.voice], tone: r.tone, seed: r.seed ?? Math.floor(Math.random() * 2147483647) } }];
  }
  if (r.tool === "3d") return [{ template: `image-to-3d-${r.detail}`, params: { image: r.picture, ...seeded() } }];
  if (r.tool === "cutout") return [{ template: "studio-cutout", params: { image: r.picture } }];
  return [{ template: "studio-upscale", params: { image: r.picture, scale: r.times / 4 } }];
}
