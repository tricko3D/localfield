import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { api, auth, useAction, type Session } from "../api.ts";
import { Button, button, Field, OneThing } from "../ui.tsx";

const OWNER_EMAIL = "owner@localfield.invalid";

/** Where to go after signing in: back to an AI app's request, or to the page that asked. */
function nextPage(search: string): string {
  const query = new URLSearchParams(search);
  if (query.has("client_id")) {
    // The server checks the request again, so its old signature isn't needed.
    for (const key of [...query.keys()]) if (["sig", "exp", "prompt"].includes(key) || key.startsWith("ba_")) query.delete(key);
    return `/api/auth/oauth2/authorize?${query}`;
  }
  const next = query.get("next") ?? "";
  return /^\/(?![/\\])/.test(next) ? next : "/studio";
}

function GitHub({ next, label = "Continue with GitHub" }: { next: string; label?: string }) {
  const start = useAction(async () => {
    const { url } = await auth<{ url: string }>("/sign-in/social", { provider: "github", callbackURL: next, errorCallbackURL: "/sign-in?failed=1" });
    location.assign(url);
  });
  return (
    <>
      <Button tone="main" className="w-full" busy={start.isPending || start.isSuccess} onClick={() => start.mutate()}>{label}</Button>
      <p className="mt-3 text-sm text-dim">Only your public GitHub profile is read. Your repositories and email address are not.</p>
    </>
  );
}

function Password({ first, next }: { first: boolean; next: string }) {
  const enter = useAction(async (password: string) => {
    if (first) await api("/api/app/password", "POST", { password });
    await auth("/sign-in/email", { email: OWNER_EMAIL, password });
    location.assign(next);
  });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); enter.mutate(String(new FormData(e.currentTarget).get("password"))); }}>
      <h1 className="text-xl">{first ? "Choose a password" : "Sign in"}</h1>
      {first && <p className="text-sm text-dim">It signs you in as the owner on this PC. It never works over the internet, where you sign in with GitHub instead.</p>}
      <input type="text" name="username" autoComplete="username" defaultValue="owner" className="hidden" readOnly />
      <Field label="Password" hint={first ? "At least 10 characters." : undefined}><input type="password" name="password" required autoFocus minLength={first ? 10 : undefined} autoComplete={first ? "new-password" : "current-password"} className="field" /></Field>
      {first && <Field label="Password again"><input type="password" name="again" required autoComplete="new-password" className="field"
        onInput={(e) => { const form = e.currentTarget.form!; e.currentTarget.setCustomValidity(e.currentTarget.value === (form.elements.namedItem("password") as HTMLInputElement).value ? "" : "The passwords are different"); }} /></Field>}
      <Button type="submit" tone="main" className="w-full" busy={enter.isPending || enter.isSuccess}>{first ? "Save password" : "Sign in"}</Button>
      {!first && <details className="text-sm text-dim"><summary>Forgot it?</summary><p className="mt-2">Run <code>npm run admin -- password forget</code> in the LocalField folder, then choose a new one here.</p></details>}
    </form>
  );
}

export function SignIn({ session }: { session: Session }) {
  const search = useSearch();
  const next = nextPage(search);
  // The server handles sign-in requests from apps, so that is a real page load and not a route.
  useEffect(() => { if (session.state !== "signed-out") location.replace(next); }, []);
  if (session.state !== "signed-out") return null;
  if (session.onPc) return <OneThing><Password first={session.needsPassword} next={next} /></OneThing>;
  return (
    <OneThing>
      <h1 className="text-xl">Sign in to LocalField</h1>
      <p className="mt-2 mb-5 text-dim">This studio runs on someone's own PC. If you're new, you can ask them for access after you sign in.</p>
      {new URLSearchParams(search).has("failed") && <p role="alert" className="mb-4 rounded-lg bg-accent-dim p-3 text-sm">GitHub didn't finish the sign-in. Try again.</p>}
      <GitHub next={next} />
    </OneThing>
  );
}

export function AskAccess({ session }: { session: Session }) {
  const ask = useAction(async (note: string) => { await api("/api/app/access", "POST", { note }); }, ["session"]);
  if (session.state === "waiting") {
    return <div role="status"><h1 className="text-xl">Your request is with the owner</h1><p className="mt-2 text-dim">This page opens by itself once they let you in. You can leave it open.</p></div>;
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); ask.mutate(String(new FormData(e.currentTarget).get("note"))); }}>
      <div><h1 className="text-xl">Ask for access</h1><p className="mt-1 text-dim">You're signed in as {session.login}. The owner decides who can use their PC.</p></div>
      <Field label="Message to the owner (optional)"><input name="note" maxLength={300} className="field" placeholder="Hi, it's Sam from work" /></Field>
      <Button type="submit" tone="main" busy={ask.isPending}>Ask for access</Button>
    </form>
  );
}

/** Opened from an invite link. Signing in is the only step. */
export function Invited({ token, session }: { token: string; session: Session }) {
  const [, go] = useLocation();
  const invite = useQuery({ queryKey: ["invite", token], enabled: session.state !== "member", staleTime: Infinity, queryFn: () => api<{ valid: boolean }>(`/api/app/invites/${token}`) });
  const join = useAction(async () => { await api(`/api/app/invites/${token}`, "POST"); go("/connect?joined=1", { replace: true }); }, ["session"]);
  const signedIn = session.state === "new" || session.state === "waiting";
  const valid = invite.data?.valid;
  useEffect(() => { if (signedIn && valid) join.mutate(); }, [signedIn, valid]);
  if (session.state === "member" && !join.isSuccess && !join.isPending) {
    return (
      <OneThing>
        <h1 className="text-xl">{session.owner ? "This is your own studio" : "You're already in"}</h1>
        <p className="mt-2 mb-5 text-dim">{session.owner ? "You're signed in as the owner, so you don't need an invite. This link still works: send it to one friend, and it lets them in." : "You didn't need this invite, so it still works for someone else."}</p>
        <div className="flex flex-wrap gap-2"><Link href="/studio" className={button("main")}>Open the studio</Link><Link href="/connect" className={button()}>Connect your AI app</Link></div>
      </OneThing>
    );
  }
  if (!invite.data || (signedIn && valid && !join.error)) return <OneThing><p role="status" className="text-dim">Opening your invite</p></OneThing>;
  if (!valid || join.error) {
    return <OneThing><h1 className="text-xl">This invite doesn't work any more</h1><p className="mt-2 mb-4 text-dim">It was already used, cancelled, or is older than a week. Ask the person who sent it for a new one.</p><Link href="/" className={button()}>What is LocalField?</Link></OneThing>;
  }
  return (
    <OneThing>
      <h1 className="text-xl">You're invited to LocalField</h1>
      <p className="mt-2 mb-5 text-dim">Make pictures, clips, speech and 3D models on your friend's PC, from this website or from your own AI app.</p>
      <GitHub next={`/invite/${token}`} label="Join with GitHub" />
    </OneThing>
  );
}
