import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { hashApiKey } from "./crypto.ts";
import type { GateDb } from "./db.ts";
import { errorBody, GateError } from "./errors.ts";
import type { Login } from "./login.ts";
import type { UserRecord } from "./types.ts";

/** Which address a request came in on. Being at the PC only opens a few extra pages, it never signs anyone in. */
export interface Door {
  pc: boolean;
  origin: string;
}

const PC_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PC_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function cameFromThisPc(c: Context): boolean {
  try {
    return PC_ADDRESSES.has(getConnInfo(c).remote.address ?? "");
  } catch {
    return false;
  }
}

/**
 * The tunnel program runs on this PC, so its visitors also come from the loopback address.
 * Cloudflare marks each of them with a header, and they keep the public host name.
 */
export function doorOf(c: Context, login: Login): Door {
  const host = (c.req.header("host") ?? "").toLowerCase();
  const refuse = (why: string) => new GateError("FORBIDDEN", why, 403);
  if (!cameFromThisPc(c)) throw refuse("This address isn't open on the network. Use the public address instead.");
  const site = login.publicOrigin();
  if (site && host === new URL(site).host) return { pc: false, origin: site };
  const tunnelled = Boolean(c.req.header("cf-ray") || c.req.header("cf-connecting-ip"));
  if (!tunnelled && PC_NAMES.has(host.replace(/:\d+$/, ""))) return { pc: true, origin: login.pcOrigin };
  throw refuse("This address isn't set up. Check the public address in the dashboard.");
}

/** Stops other websites from acting with someone's sign-in cookie. */
export function requireSameOrigin(c: Context): void {
  const origin = c.req.header("origin");
  if (origin === undefined) return;
  if (!URL.canParse(origin) || new URL(origin).host !== c.req.header("host")?.toLowerCase()) {
    throw new GateError("FORBIDDEN", "Requests from other websites are refused", 403);
  }
}

/** Scripts on the PC may use a key. Keys do nothing on the public address. */
export function keyUser(c: Context, db: GateDb): UserRecord | null {
  const key = c.req.header("x-api-key") ?? /^Bearer\s+(cg_\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  const found = key ? db.findKeyByHash(hashApiKey(key.trim())) : null;
  if (!found || found.revokedAt) return null;
  db.touchKey(found.id);
  return db.getUser(found.userId);
}

export function requireUnblocked(user: UserRecord): void {
  if (!user.disabled) return;
  throw new GateError("USER_BLOCKED", "The owner has blocked you from starting jobs for now. Your finished files are still available. Ask the owner to unblock you.", 403);
}

export function handleError(err: unknown, c: Context): Response {
  if (!(err instanceof GateError)) console.error(err);
  const known = err instanceof GateError ? err : new GateError("INTERNAL", "Internal server error", 500);
  return c.json(errorBody(known), known.status as 400);
}
