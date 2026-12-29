import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { GateError } from "./errors.ts";
import { extensionForMime, inspectImage } from "./images.ts";
import type { GateDb } from "./db.ts";
import { resolveImageRef } from "./uploads.ts";

const MAX_CHARACTERS = 50;
const REF = /^cast:([0-9a-f]{16})\/([0-2])$/;
const castInput = z.object({
  name: z.string().trim().min(1).max(60),
  look: z.string().trim().max(400).default(""),
  images: z.array(z.string()).min(1).max(3),
});

export interface CastMember {
  id: string;
  name: string;
  look: string;
  images: number;
}

/** Saved characters. Each user has their own, and can only read their own pictures. */
export function createCast(db: GateDb, outputsDir: string) {
  const dir = (userId: string, id: string) => join(dirname(outputsDir), "cast", userId, id);
  const list = (userId: string) => JSON.parse(db.getSetting(`cast.${userId}`) ?? "[]") as CastMember[];
  const store = (userId: string, cast: CastMember[]) => db.setSetting(`cast.${userId}`, JSON.stringify(cast));

  const picture = (userId: string, ref: string): Buffer => {
    const [, id, index] = REF.exec(ref) ?? [];
    if (!id || !list(userId).some((m) => m.id === id)) throw new GateError("VALIDATION_ERROR", "Unknown character picture", 404);
    const name = readdirSync(dir(userId, id)).find((file) => file.startsWith(`${index}.`));
    if (!name) throw new GateError("VALIDATION_ERROR", "Unknown character picture", 404);
    return readFileSync(join(dir(userId, id), name));
  };

  return {
    list,
    picture,
    isRef: (value: unknown): value is string => typeof value === "string" && REF.test(value),
    add(userId: string, body: unknown): CastMember {
      const parsed = castInput.safeParse(body);
      if (!parsed.success) throw new GateError("VALIDATION_ERROR", "A character needs a name and one to three pictures", 400);
      const cast = list(userId);
      if (cast.length >= MAX_CHARACTERS) throw new GateError("VALIDATION_ERROR", `You can keep ${MAX_CHARACTERS} characters. Remove one first.`, 400);
      if (cast.some((m) => m.name.toLowerCase() === parsed.data.name.toLowerCase())) {
        throw new GateError("VALIDATION_ERROR", `You already have a character named ${parsed.data.name}`, 400);
      }
      const pictures = parsed.data.images.map((ref) => {
        const bytes = Buffer.from(resolveImageRef(db, outputsDir, userId, ref), "base64");
        return { bytes, extension: extensionForMime(inspectImage(bytes).mime) };
      });
      const member = { id: randomBytes(8).toString("hex"), name: parsed.data.name, look: parsed.data.look, images: pictures.length };
      mkdirSync(dir(userId, member.id), { recursive: true });
      pictures.forEach((p, i) => writeFileSync(join(dir(userId, member.id), `${i}.${p.extension}`), p.bytes));
      store(userId, [...cast, member]);
      return member;
    },
    remove(userId: string, id: string): void {
      const cast = list(userId);
      if (!cast.some((m) => m.id === id)) throw new GateError("VALIDATION_ERROR", "Unknown character", 404);
      store(userId, cast.filter((m) => m.id !== id));
      rmSync(dir(userId, id), { recursive: true, force: true });
    },
  };
}
