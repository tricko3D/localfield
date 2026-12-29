import { useState } from "react";
import { Link } from "wouter";
import { api, useAction } from "../api.ts";
import { Button, button, Copy, Dialog, Field, Notice, Tag, when } from "../ui.tsx";
import { useAdmin, type User } from "./data.ts";

function Limit({ name, label, value, onChange }: { name: string; label: string; value: number; onChange(n: number): void }) {
  const [last, setLast] = useState(value || 20);
  return (
    <fieldset className="space-y-1.5 text-sm">
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="flex items-center gap-3">
        {value === 0 ? <span className="field w-28 text-dim">Unlimited</span> : <input type="number" min={1} step={1} required name={name} aria-label={label} value={Number.isNaN(value) ? "" : value} onChange={(e) => { const n = e.target.valueAsNumber; onChange(n); if (n) setLast(n); }} className="field w-28" />}
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={value === 0} onChange={(e) => onChange(e.target.checked ? 0 : last)} />Unlimited</label>
      </div>
    </fieldset>
  );
}

function Person({ user }: { user: User }) {
  const [hour, setHour] = useState(user.rateLimitPerHour);
  const [day, setDay] = useState(user.dailyQuota);
  const patch = useAction(async ({ body, done }: { body: object; done: string }) => { await api(`/admin/api/users/${user.id}`, "PATCH", body); return done; }, ["admin"]);
  const disconnect = useAction(async (id: string) => { await api(`/admin/api/apps/${id}`, "DELETE"); return "App disconnected"; }, ["admin"]);
  const changed = hour !== user.rateLimitPerHour || day !== user.dailyQuota;
  return (
    <li className="panel space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="flex items-center gap-2"><h2>{user.name}</h2><Tag tone={user.disabled ? "bad" : user.askFirst ? "warn" : "good"}>{user.disabled ? "Blocked" : user.askFirst ? "Asks you first" : "Can start jobs"}</Tag></div><p className="text-sm text-dim">{user.owner ? "You" : user.login.replace(/@github$/, " on GitHub")}</p></div>
        {!user.owner && <Button tone={user.disabled ? "main" : "risk"} disabled={patch.isPending} onClick={() => patch.mutate({ body: { disabled: !user.disabled }, done: `${user.name} is ${user.disabled ? "unblocked" : "blocked"}` })}>{user.disabled ? "Unblock" : "Block"} {user.name}</Button>}
      </div>
      {user.disabled && <p className="rounded-lg bg-accent-dim p-3 text-sm">New jobs are refused and waiting ones are on hold. Their apps, limits and finished files are kept.</p>}
      {!user.owner && (
        <label className="flex max-w-prose items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-accent" checked={user.askFirst} disabled={patch.isPending} onChange={(e) => patch.mutate({ body: { askFirst: e.target.checked }, done: e.target.checked ? `${user.name}'s new jobs wait for you` : `${user.name}'s jobs follow the gate again` })} />
          <span><strong>Ask me</strong><span className="block text-dim">New jobs from {user.name} wait in the queue until you approve them, even while the gate is open. Jobs you already approved, or that were already in line, still run. When you turn this off, waiting jobs follow the gate again.</span></span>
        </label>
      )}
      {!user.owner && <form className="flex flex-wrap items-end gap-x-8 gap-y-4" onSubmit={(e) => { e.preventDefault(); patch.mutate({ body: { rateLimitPerHour: hour, dailyQuota: day }, done: "Limits saved" }); }}>
        <Limit name="hour" label="Jobs per hour" value={hour} onChange={setHour} />
        <Limit name="day" label="Jobs per day" value={day} onChange={setDay} />
        <Button type="submit" disabled={!changed || patch.isPending}>Save limits</Button>
      </form>}
      <section className="space-y-2">
        <h3>Connected apps</h3>
        {user.apps.length === 0 && <p className="text-sm text-dim">None yet.</p>}
        {user.apps.map((a) => <div key={a.id} className="flex items-center justify-between gap-3 rounded-lg bg-ink p-3 text-sm"><span><strong>{a.app}</strong> <span className="text-dim">added {when(a.createdAt)}</span></span><Button tone="risk" onClick={() => disconnect.mutate(a.id)}>Disconnect</Button></div>)}
      </section>
    </li>
  );
}

interface Waiting {
  requests: Array<{ login: string; name: string; note: string; createdAt: number }>;
  invites: Array<{ id: string; note: string; expiresAt: number }>;
}

function Requests({ requests }: Pick<Waiting, "requests">) {
  const answer = useAction(async ({ login, name, allow }: { login: string; name: string; allow: boolean }) => {
    await api(`/admin/api/access/${encodeURIComponent(login)}`, "POST", { allow });
    return allow ? `${name} can use the studio now` : "Request removed";
  }, ["admin"]);
  if (!requests.length) return null;
  return (
    <section>
      <h2 className="mb-3">Asking for access</h2>
      <ul className="space-y-2">
        {requests.map((r) => (
          <li key={r.login} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent bg-panel p-4">
            <div className="min-w-0"><h3>{r.name}</h3><p className="text-sm text-dim"><a href={`https://github.com/${r.login}`} target="_blank" rel="noreferrer" className="underline">{r.login}</a> on GitHub, {when(r.createdAt)}</p>{r.note && <p className="mt-1 text-sm break-words">“{r.note}”</p>}</div>
            <div className="flex gap-2"><Button onClick={() => answer.mutate({ ...r, allow: false })}>Don't allow</Button><Button tone="main" onClick={() => answer.mutate({ ...r, allow: true })}>Let {r.name} in</Button></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Invites({ invites }: Pick<Waiting, "invites">) {
  const cancel = useAction(async (id: string) => { await api(`/admin/api/invites/${id}`, "DELETE"); return "Invite cancelled"; }, ["admin"]);
  if (!invites.length) return null;
  return (
    <section>
      <h2 className="mb-3">Invites not used yet</h2>
      <ul className="panel divide-y divide-line">
        {invites.map((i) => <li key={i.id} className="flex items-center justify-between gap-3 p-4 text-sm"><span><strong>{i.note || "No name"}</strong> <span className="text-dim">works until {when(i.expiresAt)}</span></span><Button tone="risk" disabled={cancel.isPending} onClick={() => cancel.mutate(i.id)}>Cancel invite</Button></li>)}
      </ul>
    </section>
  );
}

function Invite({ onClose }: { onClose(): void }) {
  const address = useAdmin<{ url: string }>("/public").data;
  const [link, setLink] = useState("");
  const make = useAction(async (note: string) => { setLink((await api<{ link: string }>("/admin/api/invites", "POST", { note })).link); }, ["admin"]);
  if (!address) return null;
  return (
    <Dialog title="Invite someone" onClose={onClose}>
      {!address.url ? (
        <><p className="mb-5 text-dim">People need an address they can reach. Set it up once, then every invite is just a link.</p><Link href="/admin/address" className={button("main")}>Set up the public address</Link></>
      ) : link ? (
        <><p className="mb-3">Send this link to them. They sign in with GitHub and they're in.</p><code className="code mb-3 break-all whitespace-normal">{link}</code><Copy text={link} label="Copy link" /><p className="mt-4 text-sm text-dim">It works for one person, until a week from now. It's only shown here once.</p></>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); make.mutate(String(new FormData(e.currentTarget).get("note"))); }}>
          <Field label="Who is it for? (optional)" hint="Only you see this."><input name="note" maxLength={80} autoFocus className="field" /></Field>
          <Button type="submit" tone="main" className="w-full" disabled={make.isPending}>Make invite link</Button>
        </form>
      )}
    </Dialog>
  );
}

export function People() {
  const { data, error } = useAdmin<{ users: User[] }>("/users");
  const waiting = useAdmin<Waiting>("/access", 5000).data;
  const [inviting, setInviting] = useState(false);
  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between"><h1>People</h1><Button tone="main" onClick={() => setInviting(true)}>Invite someone</Button></div>
      {waiting && <><Requests requests={waiting.requests} /><Invites invites={waiting.invites} /></>}
      {error ? <Notice title="People couldn't load">{error.message}</Notice> : <ul className="space-y-4">{data?.users.map((u) => <Person key={`${u.id}/${u.rateLimitPerHour}/${u.dailyQuota}`} user={u} />)}</ul>}
      {inviting && <Invite onClose={() => setInviting(false)} />}
    </div>
  );
}
