import { useQuery } from "@tanstack/react-query";
import { Redirect } from "wouter";
import { api, auth, useAction, type Session } from "../api.ts";
import { Button, OneThing } from "../ui.tsx";
import { AskAccess } from "./Join.tsx";

/** An AI app asks to be connected. The address holds its request, signed by the server. */
export function Allow({ session }: { session: Session }) {
  const query = new URLSearchParams(location.search);
  const app = useQuery({ queryKey: ["app-name", location.search], enabled: session.state === "member", staleTime: Infinity, queryFn: () => api<{ name: string }>(`/api/app/app-name?client_id=${encodeURIComponent(query.get("client_id") ?? "")}`) });
  const decide = useAction(async (accept: boolean) => {
    location.assign((await auth<{ url: string }>("/oauth2/consent", { accept, oauth_query: location.search.slice(1) })).url);
  });
  if (session.state === "signed-out") return <Redirect to={`/sign-in${location.search}`} replace />;
  if (session.state !== "member") return <OneThing><AskAccess session={session} /></OneThing>;
  if (app.error) return <OneThing><h1 className="text-xl">This sign-in can't continue</h1><p className="mt-2 text-dim">{app.error.message}</p></OneThing>;
  if (!app.data) return <OneThing><p className="text-dim">Checking the app</p></OneThing>;
  if (decide.isSuccess) return <OneThing><h1 className="text-xl">Back to your app</h1><p className="mt-2 text-dim">You can close this page once the app says it's connected.</p></OneThing>;
  const back = URL.parse(query.get("redirect_uri") ?? "");
  const returnsTo = back?.host || back?.protocol.replace(":", "") || "an unknown place";
  const here = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(returnsTo);
  return (
    <OneThing>
      <h1 className="text-2xl break-words">Allow “{app.data.name}”?</h1>
      <p className="mt-3 text-dim">It can make things in the studio as {session.name}, and see what you've made and your saved characters. It can't open the dashboard.</p>
      <dl className="my-5 space-y-3 rounded-xl bg-ink p-4 text-sm">
        <div><dt className="text-dim">Signed in as</dt><dd className="font-semibold">{session.login || session.name}</dd></div>
        <div><dt className="text-dim">Returns to</dt><dd className="font-semibold wrap-anywhere">{here ? `An app on this computer (${returnsTo})` : returnsTo}</dd></div>
      </dl>
      <p className="mb-5 text-sm text-dim">Only allow this if you just started it yourself.</p>
      <div className="flex gap-2"><Button className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Don't allow</Button><Button tone="main" className="flex-1" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Allow</Button></div>
    </OneThing>
  );
}
