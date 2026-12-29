import sharp from "sharp";
import { GateError } from "./errors.ts";

/** What all frames of one picture may add up to. A small animated file can otherwise unpack to many gigabytes. */
const MAX_FRAME_PIXELS = 100_000_000;

export interface ImageInfo {
  mime: string;
  width: number;
  height: number;
  bytes: number;
}

function u16be(buf: Buffer, offset: number): number {
  return buf.readUInt16BE(offset);
}

function u32be(buf: Buffer, offset: number): number {
  return buf.readUInt32BE(offset);
}

function parsePng(buf: Buffer): ImageInfo | null {
  if (buf.length < 24) return null;
  if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return { mime: "image/png", width: u32be(buf, 16), height: u32be(buf, 20), bytes: buf.length };
}

function parseGif(buf: Buffer): ImageInfo | null {
  if (buf.length < 10) return null;
  const sig = buf.subarray(0, 6).toString("ascii");
  if (sig !== "GIF87a" && sig !== "GIF89a") return null;
  return { mime: "image/gif", width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), bytes: buf.length };
}

function parseJpeg(buf: Buffer): ImageInfo | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    const size = u16be(buf, offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        mime: "image/jpeg",
        height: u16be(buf, offset + 5),
        width: u16be(buf, offset + 7),
        bytes: buf.length,
      };
    }
    offset += 2 + size;
  }
  return null;
}

function parseWebp(buf: Buffer): ImageInfo | null {
  if (buf.length < 30) return null;
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF") return null;
  if (buf.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { mime: "image/webp", width, height, bytes: buf.length };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { mime: "image/webp", width, height, bytes: buf.length };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { mime: "image/webp", width, height, bytes: buf.length };
  }
  return null;
}

export function inspectImage(buf: Buffer): ImageInfo {
  const info = parsePng(buf) || parseJpeg(buf) || parseGif(buf) || parseWebp(buf);
  if (!info || info.width < 1 || info.height < 1) {
    throw new GateError("VALIDATION_ERROR", "Input image must be PNG, JPEG, GIF, or WebP", 400);
  }
  return info;
}

/** Animated PNGs say how many frames they have in a chunk before the picture data. */
function pngFrames(buf: Buffer): number {
  for (let at = 8; at + 12 <= buf.length; at += 12 + buf.readUInt32BE(at)) {
    const chunk = buf.toString("latin1", at + 4, at + 8);
    if (chunk === "acTL") return buf.readUInt32BE(at + 8);
    if (chunk === "IDAT") break;
  }
  return 1;
}

/** Refuses pictures that would take far more memory than their file size suggests. */
export async function checkFrames(buf: Buffer): Promise<void> {
  const info = inspectImage(buf);
  const meta = await sharp(buf).metadata().catch(() => {
    throw new GateError("VALIDATION_ERROR", "This picture is damaged or can't be read", 400);
  });
  const frames = info.mime === "image/png" ? pngFrames(buf) : (meta.pages ?? 1);
  if (Math.max(info.width * info.height, meta.width * meta.height) * frames > MAX_FRAME_PIXELS) {
    throw new GateError("VALIDATION_ERROR", "This picture is too large, or has too many frames", 400);
  }
}

/** The first frame as a plain PNG. ComfyUI only ever gets these, because it unpacks every frame of a file. */
export async function stillPicture(buf: Buffer): Promise<Buffer> {
  const { width, height } = inspectImage(buf);
  // The size was checked when the job was sent, so nothing larger may come out now.
  return sharp(buf, { pages: 1, limitInputPixels: width * height, failOn: "error" }).rotate().png({ compressionLevel: 3 }).toBuffer();
}

export function decodeImageParam(value: unknown): Buffer {
  if (typeof value !== "string" || !value.trim()) {
    throw new GateError("VALIDATION_ERROR", "Image param must be a base64 string or data URL", 400);
  }
  const trimmed = value.trim();
  const dataUrl = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(trimmed);
  const b64 = dataUrl ? dataUrl[2] : trimmed;
  try {
    return Buffer.from(b64, "base64");
  } catch {
    throw new GateError("VALIDATION_ERROR", "Image param is not valid base64", 400);
  }
}

export function extensionForMime(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "png";
}
