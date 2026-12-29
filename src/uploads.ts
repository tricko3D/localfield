import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GateError } from "./errors.ts";
import { extensionForMime, inspectImage } from "./images.ts";
import type { GateDb } from "./db.ts";

// Pictures are too large to pass through an AI assistant's context, so it uploads
// the file once (or points at an earlier result) and sends the short reference.
const MAX_UPLOADS_PER_USER = 20;
const MAX_AGE_MS = 24 * 3600_000;

const userDir = (outputsDir: string, userId: string) => join(dirname(outputsDir), "uploads", userId);

export function saveUpload(outputsDir: string, userId: string, bytes: Buffer, maxBytes: number): string {
  if (bytes.length > maxBytes) throw new GateError("PAYLOAD_TOO_LARGE", `Image exceeds ${maxBytes} bytes`, 413);
  const info = inspectImage(bytes);
  const dir = userDir(outputsDir, userId);
  mkdirSync(dir, { recursive: true });
  const kept = readdirSync(dir)
    .map((name) => ({ name, at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  kept.forEach((file, index) => {
    if (index >= MAX_UPLOADS_PER_USER - 1 || Date.now() - file.at > MAX_AGE_MS) rmSync(join(dir, file.name));
  });
  const id = randomBytes(12).toString("hex");
  writeFileSync(join(dir, `${id}.${extensionForMime(info.mime)}`), bytes);
  return `upload:${id}`;
}

/** Turns "upload:<id>" or "job:<id>/<file>" into base64, only for the caller's own files. */
export function resolveImageRef(db: GateDb, outputsDir: string, userId: string, value: string): string {
  const missing = () => new GateError("VALIDATION_ERROR", `Unknown image reference '${value}'`, 400);
  const upload = /^upload:([0-9a-f]{24})$/.exec(value);
  if (upload) {
    const dir = userDir(outputsDir, userId);
    let name: string | undefined;
    try {
      name = readdirSync(dir).find((n) => n.startsWith(`${upload[1]}.`));
    } catch {
      /* no uploads yet */
    }
    if (!name) throw missing();
    return readFileSync(join(dir, name)).toString("base64");
  }
  const ref = /^job:([A-Za-z0-9_-]+)\/([A-Za-z0-9._-]+)$/.exec(value);
  if (ref) {
    const job = db.getJob(ref[1]);
    if (!job || job.userId !== userId) throw missing();
    const output = db.listOutputs(job.id).find((o) => o.filename === ref[2] && o.mime.startsWith("image/"));
    if (!output) throw missing();
    return readFileSync(join(outputsDir, job.id, output.filename)).toString("base64");
  }
  return value;
}
