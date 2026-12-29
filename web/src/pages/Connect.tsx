import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "wouter";
import { api, useAction, type Session } from "../api.ts";
import { AddToClaude, ClaudeByHand, onlyOnPc } from "../claude.tsx";
import { Cover } from "../scene.tsx";
import { Button, button, Copy, when } from "../ui.tsx";

const Command = ({ children }: { children: string }) => (
  <div className="mt-2 flex items-start gap-2"><code className="code min-w-0 flex-1 whitespace-pre">{children}</code><Copy text={children} /></div>
);

export function Connect({ session }: { session: Session }) {
  const url = session.mcpUrl;
  const [picked, setPicked] = useState("Claude");
  const joined = useSearchParams()[0].has("joined");
  const onlyHere = onlyOnPc(url);
  const apps = useQuery({ queryKey: ["apps"], queryFn: async () => (await api<{ apps: Array<{ id: string; app: string; createdAt: number }> }>("/api/app/apps")).apps, refetchInterval: 5000 });
  const remove = useAction(async (id: string) => { await api(`/api/app/apps/${id}`, "DELETE"); return "Disconnected"; }, ["apps"]);
  const config = JSON.stringify({ url });
  const cursor = `cursor://anysphere.cursor-deeplink/mcp/install?name=localfield&config=${encodeURIComponent(btoa(config))}`;
  const guides: Record<string, ReactNode[]> = {
    Claude: [<><AddToClaude url={url} /><p>Claude opens with the name and address filled in. Press <b>Add</b> there.</p><ClaudeByHand url={url} /></>, <>Press <b>Connect</b> next to LocalField. If it asks who you are, sign in with GitHub.</>],
    "Claude Code": [<>Run this in a terminal.<Command>{`claude mcp add --transport http --scope user localfield ${url}`}</Command></>, <>Start Claude Code, type <code>/mcp</code>, choose <b>localfield</b> and then <b>Authenticate</b>.</>],
    Codex: [<>Run this in a terminal.<Command>{`codex mcp add localfield --url ${url}`}</Command></>, <>If the sign-in page doesn't open by itself, run this.<Command>codex mcp login localfield</Command></>],
    Cursor: [<><a href={cursor} className={button("main", "mt-1")}>Add to Cursor</a></>, <>In Cursor's MCP settings, sign in to <b>localfield</b>.</>],
    "VS Code": [<>Run this in a terminal.<Command>{`code --add-mcp '${JSON.stringify({ name: "localfield", type: "http", url })}'`}</Command></>, <>Start the <b>localfield</b> server from the MCP list and allow the sign-in.</>],
    "Another app": [<>Add a remote MCP server (streamable HTTP) with this address.<Command>{url}</Command></>, <>Choose OAuth if it asks how to sign in.</>],
  };
  return (
    <><Cover id="drowned-bells"><h1 className="headline">{joined ? "You're in" : "Connect your AI app"}</h1><p className="mt-3 max-w-xl text-lg">{joined ? "Make things on this website right away, or add LocalField to Claude and just ask for what you want." : "Your assistant can then use every tool here. There's no key to copy: a page opens in your browser and you press Allow."}</p>{joined && <Link href="/studio" className={button("plain", "mt-6 min-h-12 border-transparent bg-ink/60 px-6")}>Go to the studio</Link>}</Cover>
    <div className="stage grid gap-10 pt-4 pb-16 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0 space-y-8">
        <div role="group" aria-label="AI app" className="flex flex-wrap gap-1.5">
          {Object.keys(guides).map((name) => <button key={name} aria-pressed={name === picked} onClick={() => setPicked(name)} className="min-h-11 rounded-lg border border-edge px-3 text-sm font-medium text-dim transition active:scale-[0.97] hover:border-dim hover:text-text aria-pressed:border-accent aria-pressed:bg-accent-dim aria-pressed:text-text">{name}</button>)}
        </div>
        <ol className="space-y-6">
          {[...guides[picked], <>Press <b>Allow</b> on the page that opens. The app then shows up on this page{picked === "Claude" && ", and LocalField works in Claude on your phone too"}.</>].map((step, i) => (
            <li key={picked + i} className="grid grid-cols-[2rem_1fr] gap-3"><span className="grid size-8 place-items-center rounded-full bg-raised text-sm font-bold">{i + 1}</span><div className="min-w-0 space-y-3 pt-1">{step}</div></li>
          ))}
        </ol>
        {onlyHere && <p className="max-w-prose rounded-lg bg-accent-dim p-3 text-sm">This address only works for apps on this PC. Claude on the web and other devices need a <a href="/admin/address" className="underline">public address</a>.</p>}
        <section>
          <h2 className="mb-3">Then ask for something</h2>
          <ul className="max-w-prose space-y-2 text-dim">
            {["Make a 20-second short film about a lost umbrella, with the same character in every shot.", "Turn this product photo into five ads for Instagram.", "Make a treasure chest I can use in Roblox."].map((t) => <li key={t} className="rounded-lg bg-panel px-4 py-3 text-text">{t}</li>)}
          </ul>
          <p className="mt-3 max-w-prose text-sm text-dim">Skills for films, ads, characters and 3D come with the connection. In Claude Code, type <code>/</code> and look for localfield. <Link href="/skills" className="underline">See all skills</Link></p>
        </section>
      </div>
      <aside className="space-y-3">
        <h2>Connected apps</h2>
        {apps.data?.length === 0 && <p className="text-sm text-dim">None yet.</p>}
        <ul className="space-y-2">
          {apps.data?.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 rounded-xl bg-panel p-3 text-sm"><span className="min-w-0"><strong className="block truncate">{a.app}</strong><span className="text-dim">Added {when(a.createdAt)}</span></span><Button tone="risk" disabled={remove.isPending} onClick={() => remove.mutate(a.id)}>Disconnect</Button></li>
          ))}
        </ul>
      </aside>
    </div></>
  );
}
