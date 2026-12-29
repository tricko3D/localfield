import type { ReactNode } from "react";
import { useState } from "react";
import { api, useAction } from "../api.ts";
import { Button, Copy, Field, Loading, Notice, Tag } from "../ui.tsx";
import { useAdmin } from "./data.ts";

interface Settings { url: string; githubId: string; hasSecret: boolean; owner: string; port: number; onPc: boolean }

const Value = ({ name, children }: { name: string; children: string }) => (
  <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><p className="mb-1 text-sm text-dim">{name}</p><code className="code py-2.5">{children}</code></div><Copy text={children} /></div>
);
const Step = ({ number, title, children }: { number: number; title: string; children: ReactNode }) => (
  <section className="grid gap-x-4 gap-y-3 p-5 sm:grid-cols-[2rem_1fr]"><span aria-hidden className="grid size-8 place-items-center rounded-full bg-accent text-sm font-bold text-ink">{number}</span><div className="min-w-0 space-y-3"><h2 className="pt-0.5">{title}</h2>{children}</div></section>
);
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="underline">{children}</a>;

export function PublicAddress() {
  const { data, error } = useAdmin<Settings>("/public");
  const [typed, setTyped] = useState<string | null>(null);
  const save = useAction(async (form: FormData) => {
    await api("/admin/api/public", "PUT", { ...Object.fromEntries(form), url: address });
    return "Public address saved";
  }, ["admin", "session"]);
  if (error) return <Notice title="The public address couldn't load">{error.message}</Notice>;
  if (!data) return <Loading />;
  const domain = typed ?? data.url.replace("https://", "");
  const address = `https://${domain.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "") || "studio.example.com"}`;
  return (
    <div className="max-w-3xl">
      <div className="flex items-center gap-3"><h1>Public address</h1>{data.url && <Tag tone="good">Set up</Tag>}</div>
      <p className="mt-1 mb-6 text-dim">Lets friends and AI apps reach this PC from anywhere. Visitors sign in with GitHub, and only people you invite can use the studio. The address works while this PC is on.</p>
      {!data.onPc ? <Notice title="Open this page on the PC"><p>The address and its sign-in can only be changed at http://localhost:{data.port}.</p></Notice> : (
        <form className="panel divide-y divide-line" onSubmit={(e) => { e.preventDefault(); save.mutate(new FormData(e.currentTarget)); }}>
          <Step number={1} title="Choose the address">
            <Field label="Address" hint="A name on a domain whose nameservers are at Cloudflare. It gets one new record, and nothing else on the domain changes."><input value={domain} onChange={(e) => setTyped(e.target.value)} required placeholder="studio.example.com" autoCapitalize="none" spellCheck={false} className="field" /></Field>
          </Step>
          <Step number={2} title="Create the GitHub sign-in">
            <p className="text-sm text-dim">Open <Out href="https://github.com/settings/applications/new">GitHub's new OAuth app page</Out> and fill in these values.</p>
            <Value name="Application name">LocalField</Value>
            <Value name="Homepage URL">{address}</Value>
            <Value name="Authorization callback URL">{`${address}/api/auth/callback/github`}</Value>
            <p className="text-sm text-dim">Leave device flow off and register the app. Then press “Generate a new client secret” and copy both values here. The secret stays on this PC and isn't shown again.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Client ID"><input name="githubId" required defaultValue={data.githubId} autoComplete="off" spellCheck={false} className="field" /></Field>
              <Field label="Client secret"><input name="githubSecret" type="password" required={!data.hasSecret} autoComplete="off" placeholder={data.hasSecret ? "Saved. Type a new one to replace it" : ""} className="field" /></Field>
            </div>
            <Field label="Your GitHub username" hint="This account opens the dashboard from outside. Everyone else is refused."><input name="owner" required defaultValue={data.owner} autoComplete="off" autoCapitalize="none" spellCheck={false} className="field" /></Field>
            <Button type="submit" tone="main" disabled={save.isPending}>{save.isPending ? "Checking" : "Save"}</Button>
          </Step>
          <Step number={3} title="Open the tunnel">
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              <li>Open the <Out href="https://dash.cloudflare.com/">Cloudflare dashboard</Out>, go to Networking, then Tunnels, and create a tunnel named <b>localfield</b>.</li>
              <li>Choose this PC's system. Run the install command Cloudflare shows, in a terminal opened as administrator. It holds a private token, so don't share it.</li>
              <li>In the tunnel, choose <b>Add route</b>, then <b>Published application</b>, and use these values.</li>
            </ol>
            <Value name="Hostname">{address.replace("https://", "")}</Value>
            <Value name="Service">{`http://localhost:${data.port}`}</Value>
            <p className="text-sm text-dim">Only publish this port. ComfyUI's own port must stay private, because it has no sign-in.</p>
          </Step>
          <Step number={4} title="Check it">
            <p className="text-sm text-dim">Open <Out href={data.url || address}>{address}</Out> on your phone with Wi-Fi off, and sign in with GitHub. Then invite someone under People.</p>
          </Step>
        </form>
      )}
    </div>
  );
}
