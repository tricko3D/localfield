import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import worker from "../edge/worker.ts";
import { buildSite } from "../src/publish-site.ts";
import { listSkills } from "../src/skills.ts";

const SITE = "https://studio.example.com";
const realFetch = globalThis.fetch;
const FILES: Record<string, string> = { "/index.html": "the page", "/assets/a.mp4": "0123456789" };
const env = { ASSETS: { fetch: async (at: Request | string) => { const file = FILES[new URL(typeof at === "string" ? at : at.url).pathname]; return new Response(file ?? null, { status: file ? 200 : 404 }); } } };

/** What the PC, or Cloudflare in its place, answers. */
const pc = (answer: () => Response) => { const asked: string[] = []; globalThis.fetch = (async (r: Request) => (asked.push(new URL(r.url).pathname), answer())) as typeof fetch; return asked; };
const off = () => new Response("error code: 1033", { status: 530, headers: { "content-type": "text/plain" } });
const get = (path: string, headers: Record<string, string> = {}, method = "GET") => worker.fetch(new Request(SITE + path, { headers, method }), env);
const HTML = { accept: "text/html,*/*" };

describe("the always-on site", () => {
  afterEach(() => { globalThis.fetch = realFetch; });

  it("answers the public pages without asking the PC", async () => {
    const asked = pc(off);
    for (const path of ["/", "/?from=chat", "/about", "/skills", "/skills/"]) {
      const res = await get(path, HTML);
      assert.equal(res.status, 200, path);
      assert.equal(await res.text(), "the page");
      assert.match(res.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
    }
    assert.deepEqual(asked, []);
  });

  it("passes everything else through, with the PC's own answer and errors", async () => {
    const asked = pc(() => Response.json({ ok: false, error: { code: "INTERNAL" } }, { status: 502 }));
    assert.equal(((await (await get("/api/app/jobs")).json()) as { error: { code: string } }).error.code, "INTERNAL");
    await get("/mcp", {}, "POST");
    await get("/studio", HTML);
    await get("/", {}, "POST");
    assert.deepEqual(asked, ["/api/app/jobs", "/mcp", "/studio", "/"]);
  });

  it("says that the studio is offline", async () => {
    for (const down of [off, () => new Response("Bad Gateway", { status: 502 }), () => { throw new Error("no route"); }]) {
      pc(down);
      const page = await get("/studio", HTML);
      assert.equal(page.status, 503);
      assert.equal(await page.text(), "the page");
      const api = await get("/api/app/session");
      assert.equal(api.status, 503);
      assert.equal(((await api.json()) as { error: { code: string } }).error.code, "OFFLINE");
    }
  });

  it("sends part of a clip, and http visitors to https", async () => {
    const range = async (value: string) => { const res = await get("/assets/a.mp4", { range: value }); return [res.status, res.headers.get("content-range"), await res.text()]; };
    assert.deepEqual(await range("bytes=0-1"), [206, "bytes 0-1/10", "01"]);
    assert.deepEqual(await range("bytes=7-"), [206, "bytes 7-9/10", "789"]);
    assert.deepEqual(await range("bytes=-3"), [206, "bytes 7-9/10", "789"]);
    assert.equal((await range("bytes=99-"))[0], 416);
    const res = await worker.fetch(new Request("http://studio.example.com/skills?a=1"), env);
    assert.deepEqual([res.status, res.headers.get("location")], [308, `${SITE}/skills?a=1`]);
  });

  it("publishes every skill, and only public files", { skip: !existsSync(new URL("../web/dist/index.html", import.meta.url)) && "the website isn't built" }, () => {
    const out = mkdtempSync(join(tmpdir(), "localfield-site-"));
    try {
      const settings = JSON.parse(readFileSync(buildSite(SITE, out), "utf8"));
      const read = (name: string) => readFileSync(join(out, "public", name), "utf8");
      assert.deepEqual([settings.routes, settings.workers_dev, settings.preview_urls], [["studio.example.com/*"], false, false]);
      assert.ok(!read("index.html").includes("{{origin}}"));
      for (const { name } of listSkills()) {
        assert.equal(read(`skills/${name}/SKILL.md`), readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), "utf8"));
        assert.ok(read("llms.txt").includes(`${SITE}/skills/${name}/SKILL.md`));
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
