import { useState } from "react";
import { useSearchParams } from "wouter";
import { api, useAction } from "../api.ts";
import { Button, Dialog, Field, Loading, Notice, Tag, when } from "../ui.tsx";
import { useAdmin } from "./data.ts";

interface Connection {
  connected: boolean;
  appsAllowed: boolean;
  problem?: string;
  account?: { used: number; limit: number | null; left: number | null; expires: string | null };
}
const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const TOUCHES = ["admin", "session", "cloud"];

export function OpenRouter() {
  const { data, error } = useAdmin<Connection>("/openrouter");
  const [search] = useSearchParams();
  const [pasting, setPasting] = useState<{ url: string; state: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const start = useAction(async () => {
    const { url, state, paste } = await api<{ url: string; state: string; paste: boolean }>("/admin/api/openrouter/start", "POST", {});
    if (paste) setPasting({ url, state });
    else location.assign(url);
  });
  const finish = useAction(async (code: string) => { await api("/admin/api/openrouter/finish", "POST", { state: pasting!.state, code }); setPasting(null); return "OpenRouter is connected"; }, TOUCHES);
  const change = useAction(async (body: { key?: string; appsAllowed?: boolean }) => { await api("/admin/api/openrouter", "PUT", body); return body.key ? "OpenRouter is connected" : "Saved"; }, TOUCHES);
  const disconnect = useAction(async () => { await api("/admin/api/openrouter", "DELETE"); setLeaving(false); return "OpenRouter is disconnected"; }, TOUCHES);

  if (error) return <Notice title="OpenRouter couldn't load">{error.message}</Notice>;
  if (!data) return <Loading />;
  const { account } = data;
  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-3"><h1>OpenRouter</h1>{data.connected && <Tag tone={data.problem ? "bad" : "good"}>{data.problem ? "Problem" : "Connected"}</Tag>}</div>
      <p className="mt-1 mb-6 text-dim">Use cloud image and video models next to the local ones. Your prompts and pictures for those jobs go to OpenRouter, and each job costs credit from your account. Friends can't use it.</p>
      {search.get("problem") && !data.connected && <p role="alert" className="mb-4 rounded-lg bg-accent-dim p-3 text-sm">Couldn't connect: {search.get("problem")}</p>}
      {!data.connected ? (
        <div className="panel divide-y divide-line">
          <div className="space-y-3 p-5">
            <h2 className="text-base">Sign in with OpenRouter</h2>
            <p className="text-sm text-dim">OpenRouter asks you to approve a key for this PC. A $10 spending limit is filled in, and you can change it there.</p>
            <Button tone="main" disabled={start.isPending} onClick={() => start.mutate()}>Connect OpenRouter</Button>
          </div>
          <details className="p-5">
            <summary className="text-sm font-semibold">Use a key you already have</summary>
            <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate({ key: String(new FormData(e.currentTarget).get("key")) }); }}>
              <Field label="OpenRouter key"><input name="key" type="password" required autoComplete="off" placeholder="sk-or-" className="field" /></Field>
              <Button type="submit" disabled={change.isPending}>Save key</Button>
            </form>
          </details>
        </div>
      ) : (
        <div className="panel divide-y divide-line">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              {data.problem && <p className="text-sm text-bad">{data.problem}</p>}
              {account && <><p className="font-semibold">{account.left === null ? "No spending limit on this key" : `${dollars(account.left)} left of ${dollars(account.limit ?? 0)}`}</p><p className="text-sm text-dim">{dollars(account.used)} used so far{account.expires && `. The key ends ${when(account.expires)}`}</p></>}
            </div>
            <Button tone="risk" onClick={() => setLeaving(true)}>Disconnect</Button>
          </div>
          <label className="flex items-start gap-3 p-5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-accent" checked={data.appsAllowed} disabled={change.isPending} onChange={(e) => change.mutate({ appsAllowed: e.target.checked })} />
            <span><span className="block font-semibold">Let my AI apps use it too</span><span className="text-dim">Apps you connected, like Claude Code, can then start paid jobs without asking you here.</span></span>
          </label>
        </div>
      )}
      {pasting && (
        <Dialog title="Connect OpenRouter" onClose={() => setPasting(null)}>
          <ol className="mb-5 list-decimal space-y-2 pl-5 text-sm">
            <li><a href={pasting.url} target="_blank" rel="noreferrer" className="underline">Open OpenRouter</a> and approve the key.</li>
            <li>Copy the code it shows. It works for 10 minutes.</li>
            <li>Paste it here.</li>
          </ol>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); finish.mutate(String(new FormData(e.currentTarget).get("code"))); }}>
            <Field label="Code"><input name="code" required autoComplete="off" className="field" /></Field>
            <Button type="submit" tone="main" disabled={finish.isPending}>Connect</Button>
          </form>
        </Dialog>
      )}
      {leaving && (
        <Dialog title="Disconnect OpenRouter?" onClose={() => setLeaving(false)}>
          <p className="mb-5 text-sm text-dim">This PC forgets the key. The key itself stays in your OpenRouter account until you delete it there.</p>
          <Button tone="risk" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>Disconnect</Button>
        </Dialog>
      )}
    </div>
  );
}
