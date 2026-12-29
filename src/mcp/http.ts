import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { APPS, CINEMA, MOTIONS, SECONDS, SHAPES, TONES, VOICES } from "../presets.ts";
import { listSkills, readSkillFile } from "../skills.ts";

/** Calls the user API as the same caller, so every check there applies to MCP too. */
export type GateCall = (path: string, init?: RequestInit) => Promise<Response>;

const INLINE_IMAGE_BYTES = 4 * 1024 * 1024;

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
interface Job {
  id: string;
  template: string;
  status: string;
  holdReason: string | null;
  promptPreview: string;
  progress: number;
  progressLabel: string;
  error: string | null;
  rejectReason: string | null;
  createdAt: string;
  outputs: Array<{ filename: string; mime: string; bytes: number; url: string }>;
}

const keys = <T extends object>(choices: T) => z.enum(Object.keys(choices) as [keyof T & string, ...(keyof T & string)[]]);
const picture = z.string().describe("upload:<id> from upload_picture, or job:<job id>/<filename> to reuse a result");
const shape = keys(SHAPES).optional().describe("Default 16:9");
const count = z.number().int().min(1).max(4).optional();
const cinema = z
  .object(Object.fromEntries(Object.entries(CINEMA).map(([key, { choices }]) => [key, keys(choices).optional()])))
  .optional()
  .describe("Camera, lens, focus, framing, angle, light and color. Leave out what does not matter.");

export async function handleMcp(request: Request, call: GateCall, baseUrl: string, cloud = false): Promise<Response> {
  const json = async <T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> => {
    const res = await call(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const reply = (await res.json()) as { ok: boolean; data?: unknown; error?: { code: string; message: string } };
    if (!reply.ok) throw new Error(`${reply.error?.code}: ${reply.error?.message}`);
    return reply.data as T;
  };
  const text = (data: unknown) => ({ content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] });
  const brief = (job: Job) => ({
    job_id: job.id,
    status: job.status,
    about: job.promptPreview,
    ...(job.status === "pending" ? { waiting_for: job.holdReason === "hours" ? "The studio's opening hours" : "The owner's approval. Tell the person, and check again later instead of sending it again." } : {}),
    ...(job.status === "running" ? { progress: job.progressLabel } : {}),
    ...(job.error || job.rejectReason ? { problem: job.error ?? job.rejectReason } : {}),
    ...(job.outputs.length ? { files: job.outputs.map((o) => `job:${job.id}/${o.filename}`) } : {}),
  });
  // Only offered to the owner, once they allowed AI apps to spend their OpenRouter credit.
  const paid: Record<string, z.ZodType> = cloud
    ? {
        cloud: z
          .object({ model: z.string().describe("Id from list_cloud_models"), shape: z.string().optional(), size: z.string().optional(), seconds: z.number().int().optional(), sound: z.boolean().optional() })
          .optional()
          .describe("Use an OpenRouter model instead of the free local one. It costs the owner money and sends the prompt and pictures to OpenRouter, so only use it when they asked for a cloud model. Replaces shape, seconds, tall and quality."),
      }
    : {};
  const create = async (body: Record<string, unknown>) => {
    const { jobs, stopped } = await json<{ jobs: Job[]; stopped?: string }>("/v1/create", body);
    return text({ jobs: jobs.map(brief), ...(stopped ? { stopped } : {}), next: "Call wait_for_results with these job ids." });
  };

  const server = new McpServer(
    { name: "localfield", version: "2.0.0" },
    {
      instructions:
        "An invite-only creative studio: pictures, edits, one-click apps, video, speech and 3D. Creating tools return job ids at once; then call wait_for_results, which shows the pictures. Reuse a result as input with job:<job id>/<filename>. For anything with several steps (a short film, product ads, a repeating character, 3D, a game) call list_skills first and follow the matching skill.",
    },
  );

  server.registerTool(
    "generate_image",
    {
      description: "Make pictures from a description. About 20 to 40 seconds each.",
      inputSchema: { prompt: z.string(), shape, count, character: z.string().optional().describe("Name of a saved character to keep the same person"), cinema, seed: z.number().int().optional(), ...paid },
    },
    (args) => create({ tool: "image", ...args }),
  );
  server.registerTool(
    "edit_image",
    {
      description: "Change a picture from an instruction and keep the rest. The first picture is edited, up to two more are references.",
      inputSchema: { prompt: z.string(), pictures: z.array(picture).min(1).max(3), count, ...paid },
    },
    (args) => create({ tool: "edit", ...args }),
  );
  server.registerTool(
    "run_app",
    {
      description: `Run a one-click app on a picture. ${APPS.map((a) => `${a.id} (${a.about.toLowerCase()}; pictures: ${a.pictures.join(" + ")}${a.options ? `; option: ${a.options.join(" | ")}` : ""}${a.text ? `; text: ${a.text.label}` : ""})`).join(". ")}.`,
      inputSchema: { app: z.enum(APPS.map((a) => a.id) as [string, ...string[]]), pictures: z.array(picture).min(1).max(3), option: z.string().optional(), text: z.string().optional(), shape },
    },
    (args) => create({ tool: "app", ...args }),
  );
  server.registerTool(
    "generate_video",
    {
      description: "Make a silent clip of 2 to 5 seconds from a description, and best from a first frame. A 2 second draft takes about a minute, full quality takes much longer.",
      inputSchema: { prompt: z.string().describe("What moves and how"), picture: picture.optional().describe("First frame"), motion: keys(MOTIONS).optional(), seconds: keys(SECONDS).optional(), tall: z.boolean().optional(), quality: z.enum(["draft", "full"]).optional(), ...paid },
    },
    (args) => create({ tool: "video", ...args }),
  );
  server.registerTool(
    "speak",
    {
      description: "Turn English text into speech (.wav). <p:500> adds a pause.",
      inputSchema: { text: z.string(), voice: keys(VOICES).optional(), tone: z.enum(TONES).optional() },
    },
    (args) => create({ tool: "voice", ...args }),
  );
  server.registerTool(
    "make_3d",
    {
      description: "Turn a picture of one object on a plain background into a textured .glb. Draft takes 1 to 2 minutes, high about 5.",
      inputSchema: { picture, detail: z.enum(["draft", "high"]).optional() },
    },
    (args) => create({ tool: "3d", ...args }),
  );
  server.registerTool("remove_background", { description: "Cut out the subject as a transparent PNG.", inputSchema: { picture } }, (args) => create({ tool: "cutout", ...args }));
  server.registerTool(
    "enlarge_image",
    { description: "Enlarge a picture two or four times.", inputSchema: { picture, times: z.union([z.literal(2), z.literal(4)]).optional() } },
    (args) => create({ tool: "enlarge", ...args }),
  );

  if (cloud) {
    server.registerTool(
      "list_cloud_models",
      { description: "List the owner's OpenRouter models for pictures or video, with the shapes, sizes, lengths and input pictures each accepts.", inputSchema: { kind: z.enum(["image", "video"]) } },
      async ({ kind }) => text((await json<{ models: Array<{ kind: string }> }>("/v1/cloud-models")).models.filter((m) => m.kind === kind)),
    );
  }
  server.registerTool(
    "upload_picture",
    { description: "Get a link for sending a picture from this device. It gives an upload:<id> to use in other tools, and works for 15 minutes.", inputSchema: {} },
    async () => {
      const { link } = await json<{ link: string }>("/v1/upload-link", {});
      return text(`With a terminal, run this and read the upload:<id> it prints:\ncurl -sS --data-binary "@PICTURE" "${baseUrl}${link}"\n\nReplace PICTURE with the file path (use curl.exe in PowerShell). PNG, JPEG or WebP, up to 2048x2048 and 10 MB.\n\nWithout a terminal, ask the person to open ${baseUrl}${link} in a browser, pick the picture there, and paste back the code it shows.`);
    },
  );
  server.registerTool(
    "wait_for_results",
    {
      description: "Wait up to 50 seconds for jobs, then show finished pictures and give download commands. Call again with the ids still in 'waiting'. 'pending' means it hasn't started, and 'waiting_for' says why.",
      inputSchema: { job_ids: z.array(z.string()).min(1).max(9) },
    },
    async ({ job_ids }) => {
      const deadline = Date.now() + 50_000;
      const jobs: Job[] = [];
      for (const id of job_ids) {
        const { job } = await json<{ job: Job }>(`/v1/jobs/${encodeURIComponent(id)}/wait?timeout_ms=${Math.max(deadline - Date.now(), 1)}`);
        jobs.push(job);
      }
      const waiting = jobs.filter((j) => ["pending", "approved", "running"].includes(j.status));
      const content: Content[] = [{ type: "text", text: JSON.stringify({ jobs: jobs.map(brief), waiting: waiting.map((j) => j.id) }, null, 2) }];
      for (const job of jobs.filter((j) => j.status === "completed")) {
        const { outputs } = await json<{ outputs: Array<Job["outputs"][number] & { link: string }> }>(`/v1/jobs/${job.id}/outputs`);
        for (const output of outputs) {
          content.push({ type: "text", text: `job:${job.id}/${output.filename} (${output.mime})\ncurl -sS -o "${output.filename}" "${baseUrl}${output.link}"` });
          if (output.mime.startsWith("image/") && output.bytes <= INLINE_IMAGE_BYTES) {
            const res = await call(output.url);
            if (res.ok) content.push({ type: "image", data: Buffer.from(await res.arrayBuffer()).toString("base64"), mimeType: output.mime });
          }
        }
      }
      return { content };
    },
  );
  server.registerTool(
    "list_creations",
    { description: "List this person's recent work, newest first, to reuse or show again.", inputSchema: { limit: z.number().int().min(1).max(50).optional() } },
    async ({ limit }) => text((await json<{ jobs: Job[] }>("/v1/jobs?newest=1")).jobs.slice(0, limit ?? 15).map((job) => ({ ...brief(job), made: job.createdAt }))),
  );
  server.registerTool(
    "cancel_job",
    { description: "Stop a job that is waiting or running.", inputSchema: { job_id: z.string() } },
    async ({ job_id }) => text(brief((await json<{ job: Job }>(`/v1/jobs/${encodeURIComponent(job_id)}/cancel`, {})).job)),
  );

  server.registerTool("list_characters", { description: "List saved characters. Use a name in generate_image.", inputSchema: {} }, async () => text(await json("/v1/cast")));
  server.registerTool(
    "save_character",
    {
      description: "Save a person or character from one to three pictures, so later pictures keep the same face.",
      inputSchema: { name: z.string(), pictures: z.array(picture).min(1).max(3), look: z.string().optional().describe("Details to always include, like hair or clothes") },
    },
    async ({ name, pictures, look }) => text(await json("/v1/cast", { name, look, images: pictures })),
  );

  server.registerTool(
    "list_templates",
    { description: "Advanced: list the raw templates and params behind the tools, for submit_job.", inputSchema: {} },
    async () => text(await json("/v1/templates")),
  );
  server.registerTool(
    "submit_job",
    {
      description: "Advanced: queue a raw template with exact params. Prefer the other tools.",
      inputSchema: { template: z.string(), params: z.record(z.string(), z.unknown()) },
    },
    async ({ template, params }) => text(brief((await json<{ job: Job }>("/v1/jobs", { template, params })).job)),
  );

  const skills = listSkills();
  server.registerTool(
    "list_skills",
    { description: "List step-by-step guides: short films, product ads, consistent characters, 3D, and making games: characters, animation, effects, levels, screens and impact.", inputSchema: {} },
    async () => text(skills),
  );
  server.registerTool(
    "get_skill",
    {
      description: "Read a skill, or one of its files. Scripts run on the user's own computer: save them unchanged, and ask before installing anything.",
      inputSchema: { name: z.string(), file: z.string().optional().describe("Default SKILL.md") },
    },
    async ({ name, file }) => text(readSkillFile(name, file)),
  );
  // The same skills as prompts, which AI apps show as slash commands.
  for (const skill of skills) {
    server.registerPrompt(
      skill.name,
      { description: skill.description, argsSchema: { request: z.string().optional().describe("What you want to make") } },
      ({ request }) => ({ messages: [{ role: "user", content: { type: "text", text: `${readSkillFile(skill.name)}\n\n---\n\nFollow the skill above for this request: ${request || "ask me what I want to make."}` } }] }),
    );
  }

  // Stateless: one server per request, plain JSON replies.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
