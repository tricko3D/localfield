import { existsSync, openAsBlob } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import sharp from "sharp";
import { GateError } from "./errors.ts";
import type { GateDb } from "./db.ts";

const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".glb": "model/gltf-binary",
};

export function mimeForFile(filename: string, reported: string): string {
  return MIME_BY_EXTENSION[extname(filename).toLowerCase()] ?? reported;
}

function parseRange(header: string | undefined, size: number): { start: number; end: number } | "invalid" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end ? "invalid" : { start, end };
}

export async function outputResponse(
  opts: { db: GateDb; outputsDir: string },
  jobId: string,
  filename: string,
  rangeHeader: string | undefined,
  small = false,
): Promise<Response> {
  const output = opts.db.listOutputs(jobId).find((o) => o.filename === filename);
  if (!output) throw new GateError("JOB_NOT_FOUND", "Output not found", 404);
  const folder = join(opts.outputsDir, jobId);
  const type = mimeForFile(output.filename, output.mime);
  if (small && type.startsWith("image/")) {
    // A picture that can't be made smaller is still shown, at its full size.
    const preview = await previewResponse(join(folder, output.filename), folder, output.filename).catch(() => null);
    if (preview) return preview;
  }
  return fileResponse(join(folder, output.filename), type, "private, max-age=3600", rangeHeader);
}

const making = new Map<string, Promise<void>>();

/** A small version of a picture for lists. It is made once and kept next to the job's files. */
export async function previewResponse(picture: string | Buffer, jobFolder: string, name: string): Promise<Response> {
  const folder = join(jobFolder, ".previews");
  const path = join(folder, `${name}.webp`);
  if (!existsSync(path)) {
    const make = async () => {
      const small = await sharp(picture).rotate().resize(640, 640, { fit: "outside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
      await mkdir(folder, { recursive: true });
      await writeFile(`${path}.part`, small);
      await rename(`${path}.part`, path);
    };
    if (!making.has(path)) making.set(path, make().finally(() => making.delete(path)));
    await making.get(path);
  }
  return fileResponse(path, "image/webp", "private, max-age=86400", undefined);
}

/** A file from disk. Safari only plays a clip when it can ask for parts of it. */
export async function fileResponse(path: string, type: string, cache: string, rangeHeader: string | undefined): Promise<Response> {
  const file = await openAsBlob(path).catch(() => {
    throw new GateError("JOB_NOT_FOUND", "This file is no longer on disk", 404);
  });
  const headers = { "content-type": type, "cache-control": cache, "accept-ranges": "bytes", "x-content-type-options": "nosniff" };
  const range = parseRange(rangeHeader, file.size);
  if (range === "invalid") {
    return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${file.size}` } });
  }
  if (!range) {
    return new Response(file.stream(), { headers: { ...headers, "content-length": String(file.size) } });
  }
  return new Response(file.slice(range.start, range.end + 1).stream(), {
    status: 206,
    headers: {
      ...headers,
      "content-length": String(range.end - range.start + 1),
      "content-range": `bytes ${range.start}-${range.end}/${file.size}`,
    },
  });
}
