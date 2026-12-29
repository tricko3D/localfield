import { createHash, randomBytes } from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

export function generateApiKey(): { plaintext: string; hash: string; prefix: string } {
  const secret = randomBytes(32).toString("base64url");
  const plaintext = `cg_${secret}`;
  return { plaintext, hash: hashApiKey(plaintext), prefix: plaintext.slice(0, 10) };
}

export function hashApiKey(plaintext: string): string {
  return createHash("sha256").update(plaintext, "utf8").digest("hex");
}
