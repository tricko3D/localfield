import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { GateError } from "./errors.ts";
import { decodeImageParam, inspectImage } from "./images.ts";
import type { GateDb } from "./db.ts";
import type {
  ComfyNode,
  GateLimits,
  LoadedTemplate,
  ParamSpec,
  UserRecord,
  WorkflowManifest,
} from "./types.ts";

const paramSpecSchema = z.object({
  type: z.enum(["string", "integer", "number", "boolean", "image"]),
  required: z.boolean().optional(),
  default: z.unknown().optional(),
  description: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  maxLength: z.number().optional(),
  multipleOf: z.number().optional(),
  enum: z.array(z.union([z.string(), z.number()])).optional(),
});

const manifestSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
  title: z.string().min(1),
  description: z.string(),
  workflow: z.string().min(1),
  enabled: z.boolean().optional(),
  params: z.record(z.string(), paramSpecSchema),
  bindings: z.record(z.string(), z.object({ node: z.string(), input: z.string() })),
  limits: z
    .object({
      widthParam: z.string().optional(),
      heightParam: z.string().optional(),
      stepsParam: z.string().optional(),
      batchParam: z.string().optional(),
      maxResolution: z.number().int().optional(),
      maxInputImagePixels: z.number().int().optional(),
      timeoutMinutes: z.number().positive().optional(),
    })
    .optional(),
});

export interface ValidatedParams {
  values: Record<string, unknown>;
  images: Record<string, { bytes: Buffer; mime: string; width: number; height: number }>;
}

export function loadTemplates(dir: string, db?: GateDb): LoadedTemplate[] {
  const files = readdirSync(dir).filter((f) => f.endsWith(".manifest.json"));
  return files.map((file) => {
    const manifest = manifestSchema.parse(JSON.parse(readFileSync(join(dir, file), "utf8"))) as WorkflowManifest;
    const workflow = JSON.parse(readFileSync(join(dir, manifest.workflow), "utf8")) as Record<string, ComfyNode>;
    const stored = db?.getTemplateEnabled(manifest.name);
    const enabled = stored ?? manifest.enabled ?? true;
    return { manifest, workflow, enabled };
  });
}

export function templateCatalog(templates: LoadedTemplate[]) {
  return templates
    .filter((t) => t.enabled)
    .map((t) => ({
      name: t.manifest.name,
      title: t.manifest.title,
      description: t.manifest.description,
      params: Object.fromEntries(
        Object.entries(t.manifest.params).map(([key, spec]) => [key, publicParam(spec)]),
      ),
    }));
}

function publicParam(spec: ParamSpec) {
  return {
    type: spec.type,
    required: Boolean(spec.required) && spec.default === undefined,
    default: spec.default ?? null,
    description: spec.description ?? "",
    min: spec.min ?? null,
    max: spec.max ?? null,
    maxLength: spec.maxLength ?? null,
    multipleOf: spec.multipleOf ?? null,
    enum: spec.enum ?? null,
  };
}

function fail(message: string, details?: Record<string, unknown>): never {
  throw new GateError("VALIDATION_ERROR", message, 400, details);
}

export function validateParams(
  template: LoadedTemplate,
  raw: unknown,
  limits: GateLimits,
  user: UserRecord,
): ValidatedParams {
  if (!template.enabled) {
    throw new GateError("TEMPLATE_DISABLED", `Template ${template.manifest.name} is disabled`, 403);
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    fail("params must be an object of template fields");
  }
  const input = raw as Record<string, unknown>;
  if ("workflow" in input || "prompt_graph" in input) {
    fail("Raw workflow JSON is not accepted. Send a template name and params only.");
  }

  const allowed = new Set(Object.keys(template.manifest.params));
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) fail(`Unknown param '${key}'`, { field: key });
  }

  const values: Record<string, unknown> = {};
  const images: ValidatedParams["images"] = {};

  for (const [name, spec] of Object.entries(template.manifest.params)) {
    let value = input[name];
    if (value === undefined || value === null || value === "") {
      if (spec.default !== undefined) value = spec.default;
      else if (spec.required) fail(`Missing required param '${name}'`, { field: name });
      else continue;
    }

    if (spec.enum && !spec.enum.includes(value as string | number)) {
      fail(`Param '${name}' must be one of: ${spec.enum.join(", ")}`, { field: name });
    }

    if (spec.type === "string") {
      if (typeof value !== "string") fail(`Param '${name}' must be a string`, { field: name });
      if (spec.maxLength && value.length > spec.maxLength) {
        fail(`Param '${name}' exceeds maxLength ${spec.maxLength}`, { field: name });
      }
      values[name] = value;
    } else if (spec.type === "integer" || spec.type === "number") {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) fail(`Param '${name}' must be a number`, { field: name });
      if (spec.type === "integer" && !Number.isInteger(n)) fail(`Param '${name}' must be an integer`, { field: name });
      if (spec.min !== undefined && n < spec.min) fail(`Param '${name}' must be >= ${spec.min}`, { field: name });
      if (spec.max !== undefined && n > spec.max) fail(`Param '${name}' must be <= ${spec.max}`, { field: name });
      if (spec.multipleOf && n % spec.multipleOf !== 0) {
        fail(`Param '${name}' must be a multiple of ${spec.multipleOf}`, { field: name });
      }
      values[name] = n;
    } else if (spec.type === "boolean") {
      if (typeof value !== "boolean") fail(`Param '${name}' must be a boolean`, { field: name });
      values[name] = value;
    } else if (spec.type === "image") {
      const bytes = decodeImageParam(value);
      if (bytes.length > limits.maxInputImageBytes) {
        throw new GateError("PAYLOAD_TOO_LARGE", `Image '${name}' exceeds ${limits.maxInputImageBytes} bytes`, 413);
      }
      const info = inspectImage(bytes);
      const maxPixels = template.manifest.limits?.maxInputImagePixels ?? limits.maxInputImagePixels;
      if (info.width * info.height > maxPixels) {
        fail(`Image '${name}' exceeds max pixel count ${maxPixels}`, { field: name });
      }
      const maxRes = user.maxResolution ?? template.manifest.limits?.maxResolution ?? limits.maxResolution;
      if (info.width > maxRes || info.height > maxRes) {
        fail(`Image '${name}' exceeds max resolution ${maxRes}`, { field: name });
      }
      images[name] = { bytes, mime: info.mime, width: info.width, height: info.height };
      values[name] = `[image ${info.width}x${info.height}]`;
    }
  }

  const widthKey = template.manifest.limits?.widthParam ?? "width";
  const heightKey = template.manifest.limits?.heightParam ?? "height";
  const stepsKey = template.manifest.limits?.stepsParam ?? "steps";
  const batchKey = template.manifest.limits?.batchParam ?? "batch";
  const maxRes = user.maxResolution ?? template.manifest.limits?.maxResolution ?? limits.maxResolution;
  if (typeof values[widthKey] === "number" && (values[widthKey] as number) > maxRes) {
    fail(`width exceeds max resolution ${maxRes}`, { field: widthKey });
  }
  if (typeof values[heightKey] === "number" && (values[heightKey] as number) > maxRes) {
    fail(`height exceeds max resolution ${maxRes}`, { field: heightKey });
  }
  if (typeof values[stepsKey] === "number" && (values[stepsKey] as number) > limits.maxSteps) {
    fail(`steps exceeds max ${limits.maxSteps}`, { field: stepsKey });
  }
  if (typeof values[batchKey] === "number" && (values[batchKey] as number) > limits.maxBatch) {
    fail(`batch exceeds max ${limits.maxBatch}`, { field: batchKey });
  }

  if (values.seed === undefined && template.manifest.params.seed) {
    values.seed = Math.floor(Math.random() * 2_147_483_647);
  }

  return { values, images };
}

/** Takes an unused optional picture out of the graph, along with every input that pointed at it. */
function removeNode(workflow: Record<string, ComfyNode>, id: string): void {
  delete workflow[id];
  for (const node of Object.values(workflow)) {
    for (const [input, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value[0] === id) delete node.inputs[input];
    }
  }
}

export function applyTemplate(
  template: LoadedTemplate,
  values: Record<string, unknown>,
  uploadedImages: Record<string, string>,
): Record<string, ComfyNode> {
  const workflow = structuredClone(template.workflow);
  for (const [param, binding] of Object.entries(template.manifest.bindings)) {
    const node = workflow[binding.node];
    if (!node) {
      throw new GateError("INTERNAL", `Template binding points at missing node ${binding.node}`, 500);
    }
    if (template.manifest.params[param]?.type === "image") {
      const uploaded = uploadedImages[param];
      if (!uploaded && !template.manifest.params[param]?.required) {
        removeNode(workflow, binding.node);
        continue;
      }
      if (!uploaded) throw new GateError("INTERNAL", `Image param '${param}' was not uploaded`, 500);
      node.inputs[binding.input] = uploaded;
    } else if (values[param] !== undefined) {
      node.inputs[binding.input] = values[param];
    }
  }
  return workflow;
}

export function promptPreview(values: Record<string, unknown>): string {
  const prompt = typeof values.prompt === "string" ? values.prompt : JSON.stringify(values);
  return prompt.length > 240 ? `${prompt.slice(0, 237)}...` : prompt;
}
