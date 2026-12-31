import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Link, Redirect, Route, Switch, useLocation, useSearch } from "wouter";
import { ApiError, GUEST, useSession, useSignOut, type Session } from "./api.ts";
import { Allow } from "./pages/Allow.tsx";
import { Apps } from "./pages/Apps.tsx";
import { Characters } from "./pages/Characters.tsx";
import { Connect } from "./pages/Connect.tsx";
import { Create } from "./pages/Create.tsx";
import { Home } from "./pages/Home.tsx";
import { AskAccess, Invited, SignIn } from "./pages/Join.tsx";
import { Landing, PublicPage } from "./pages/Landing.tsx";
import { SendPicture } from "./pages/SendPicture.tsx";
import { Skills } from "./pages/Skills.tsx";
import { Button, button, Loading, Notice, OneThing, Toasts, TopBar } from "./ui.tsx";
import "./style.css";

const Admin = lazy(() => import("./admin/Admin.tsx"));
const LINKS = [
  { href: "/studio", name: "Home" }, { href: "/create/image", name: "Image" }, { href: "/create/video", name: "Video" }, { href: "/create/edit", name: "Edit" }, { href: "/create/voice", name: "Voice" },
  { href: "/create/3d", name: "3D" }, { href: "/apps", name: "Apps" }, { href: "/characters", name: "Characters" }, { href: "/skills", name: "Skills" }, { href: "/connect", name: "MCP" },
];

function Studio({ session }: { session: Session }) {
  const [path] = useLocation();
  const search = useSearch(); // a new ?from= or ?prompt= starts the form again
  const signOut = useSignOut();
  const current = LINKS.find(({ href }) => path === href || (href === "/create/image" && path === "/create") || (href === "/apps" && path.startsWith("/create/app/")));
  useEffect(() => { document.title = current && current.name !== "Home" ? `${current.name} | LocalField` : "LocalField"; }, [current]);
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar over={["/studio", "/apps", "/characters", "/skills", "/connect"].includes(path)} home="/studio" label="Pages" links={LINKS} current={current?.href}>
        {session.queue > 0 && <span className="px-1">{session.queue} in line</span>}
        {session.owner ? <Link href="/admin" className={button()}>Dashboard</Link> : <Button tone="quiet" className="-mr-3" onClick={() => signOut.mutate()}>Sign out</Button>}
      </TopBar>
      {session.blocked && <p className="bg-accent-dim px-4 py-2 text-center text-sm">The owner has paused new work for you. Your finished files are still here.</p>}
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Switch>
          <Route path="/studio"><Home session={session} /></Route>
          <Route path="/create/app/:app">{({ app }) => <Create key={`${app}?${search}`} tool="app" app={app} session={session} />}</Route>
          <Route path="/create/:tool?">{({ tool }) => <Create key={`${tool}?${search}`} tool={tool ?? "image"} session={session} />}</Route>
          <Route path="/apps"><Apps /></Route>
          <Route path="/characters"><Characters /></Route>
          <Route path="/skills"><Skills /></Route>
          <Route path="/connect"><Connect session={session} /></Route>
          <Route><div className="shell pt-10"><Notice title="This page doesn't exist"><Link href="/studio" className="underline">Go to the studio</Link></Notice></div></Route>
        </Switch>
      </main>
    </div>
  );
}

/** Everything behind the sign-in. */
function Inside({ session }: { session: Session }) {
  const [path] = useLocation();
  const search = useSearch();
  if (session.state === "signed-out") return <Redirect to={`/sign-in?next=${encodeURIComponent(path + (search && `?${search}`))}`} replace />;
  if (session.state !== "member") return <OneThing><AskAccess session={session} /></OneThing>;
  if (path.startsWith("/admin")) return session.owner ? <Suspense fallback={<div className="shell pt-24"><Loading /></div>}><Admin /></Suspense> : <OneThing><h1 className="text-xl">The dashboard is only for the owner</h1><Link href="/studio" className={button("plain", "mt-4")}>Go to the studio</Link></OneThing>;
  return <Studio session={session} />;
}

const PUBLIC = ["/", "/about", "/skills"];
const AT_THE_PC = location.hostname === "localhost";

function App() {
  const [path] = useLocation();
  const { data, error, isPending } = useSession();
  const [waited, setWaited] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setWaited(true), 1000); return () => clearTimeout(timer); }, []);
  // The public pages don't need the studio. Skills waits a moment, because members see it inside the studio.
  const open = !AT_THE_PC && PUBLIC.includes(path) && (path !== "/skills" || waited || !isPending);
  const session = data ?? (open ? GUEST : undefined);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true }); // so a screen reader starts at the new page
  }, [path]);
  if (!session && isPending) return <p className="grid min-h-dvh place-items-center text-dim" role="status">Opening LocalField</p>;
  if (!session) return <OneThing><h1 className="text-xl">{error instanceof ApiError && error.code !== "OFFLINE" ? "LocalField can't open" : "The studio isn't answering"}</h1><p className="mt-2 mb-4 text-dim">{error?.message}</p><div className="flex flex-wrap gap-3"><Button tone="main" onClick={() => location.reload()}>Try again</Button>{!AT_THE_PC && <Link href="/" className={button()}>Home page</Link>}</div></OneThing>;
  return (
    <Switch>
      <Route path="/">{session.onPc ? <Redirect to="/studio" replace /> : <Landing session={session} />}</Route>
      <Route path="/about"><Landing session={session} /></Route>
      {session.state !== "member" && <Route path="/skills"><PublicPage session={session} current="/skills" over><Skills /></PublicPage></Route>}
      <Route path="/sign-in"><SignIn session={session} /></Route>
      <Route path="/allow"><Allow session={session} /></Route>
      <Route path="/invite/:token">{({ token }) => <Invited token={token} session={session} />}</Route>
      <Route path="/files/:ticket">{({ ticket }) => <SendPicture ticket={ticket} />}</Route>
      <Route><Inside session={session} /></Route>
    </Switch>
  );
}

const client = new QueryClient({ defaultOptions: { queries: { retry: (n, err) => n < 2 && err instanceof ApiError && err.code === "OFFLINE", staleTime: 1000 } } });
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <App />
      <Toasts />
    </QueryClientProvider>
  </StrictMode>,
);
