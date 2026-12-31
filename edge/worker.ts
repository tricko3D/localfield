import { PAGE_HEADERS } from "../src/page-headers.ts";

/**
 * Runs on Cloudflare in front of the tunnel. The home page and the skills are answered here, so they
 * stay up while the PC is off. Everything else goes to the PC untouched.
 * Cloudflare sends the files made by src/publish-site.ts by itself, except the ones in RUN_FIRST.
 */
interface Env {
  ASSETS: { fetch(request: Request | string): Promise<Response> };
}

const PUBLIC_PAGES = ["/", "/about", "/skills"];
/** Cloudflare's own file server can't send part of a file, which Safari needs to play a clip. */
export const RUN_FIRST = [...PUBLIC_PAGES, "/assets/*.mp4"];
/** The first request of every page. A PC that just went to sleep would keep it waiting. */
const SESSION = "/api/app/session";
const PATIENCE_MS = 10_000;

const HSTS = { "strict-transport-security": "max-age=31536000" };

const wantsPage = (request: Request): boolean => request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");

/** Cloudflare's own error pages. LocalField answers its errors in JSON, and those have to get through. */
const isDown = (res: Response): boolean => [502, 504, 530].includes(res.status) || (res.status >= 520 && res.status <= 527) ? !res.headers.get("content-type")?.includes("application/json") : false;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === "http:" && url.hostname !== "localhost") {
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }

    const page = async (status = 200): Promise<Response> => {
      const file = await env.ASSETS.fetch(new URL("/index.html", url).href);
      return new Response(request.method === "HEAD" ? null : file.body, { status, headers: { ...PAGE_HEADERS, ...HSTS, "content-type": "text/html; charset=utf-8" } });
    };
    const reading = request.method === "GET" || request.method === "HEAD";
    if (reading && PUBLIC_PAGES.includes(url.pathname.replace(/(.)\/$/, "$1"))) return page();
    if (reading && url.pathname.endsWith(".mp4") && url.pathname.startsWith("/assets/")) {
      const clip = await env.ASSETS.fetch(url.href);
      if (clip.ok) return part(clip, request);
    }

    const answer = await askPc(request, url.pathname === SESSION || wantsPage(request));
    if (answer) return answer;
    // The page itself says that the studio is offline, and opens again once it's back.
    if (wantsPage(request)) return page(503);
    return Response.json(
      { ok: false, error: { code: "OFFLINE", message: "The studio is offline right now. Try again in a few minutes." } },
      { status: 503, headers: { ...HSTS, "cache-control": "no-store", "retry-after": "120" } },
    );
  },
};

async function askPc(request: Request, hurry: boolean): Promise<Response | null> {
  const stop = new AbortController();
  const timer = hurry ? setTimeout(() => stop.abort(), PATIENCE_MS) : undefined;
  try {
    const res = await fetch(request, hurry ? { signal: stop.signal } : undefined);
    return isDown(res) ? null : res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function part(file: Response, request: Request): Promise<Response> {
  const headers = new Headers(file.headers);
  headers.set("accept-ranges", "bytes");
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "") ?? [];
  if (!from && !to) return new Response(file.body, { headers });
  const bytes = await file.arrayBuffer();
  const size = bytes.byteLength;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  headers.delete("content-length");
  if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}
