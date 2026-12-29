import { useEffect } from "react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import { api, useAction, useSignOut } from "../api.ts";
import { Button, button, Notice, TopBar } from "../ui.tsx";
import { Cover } from "../scene.tsx";
import { MODES, useStatus, type Mode } from "./data.ts";
import { Health, Schedule, Templates } from "./Settings.tsx";
import { OpenRouter } from "./OpenRouter.tsx";
import { People } from "./People.tsx";
import { Programs } from "./Programs.tsx";
import { PublicAddress } from "./PublicAddress.tsx";
import { History, Queue } from "./Work.tsx";

const PAGES = [["queue", "Queue", Queue], ["history", "History", History], ["programs", "Launch", Programs], ["people", "People", People], ["templates", "Templates", Templates], ["schedule", "Schedule", Schedule], ["address", "Public address", PublicAddress], ["openrouter", "OpenRouter", OpenRouter], ["health", "Health", Health]] as const;

/** Whether friends can use the card right now. Each state has its own picture. */
function Gate({ big }: { big: boolean }) {
  const { data } = useStatus();
  const change = useAction(async (override: Mode | null) => {
    await api("/admin/api/mode", "POST", { override });
    return override ? MODES[override].title : "The gate follows the schedule";
  }, ["admin"]);
  if (!data) return <div className={`under-bar ${big ? "min-h-[30rem] sm:min-h-[64dvh]" : "min-h-[19rem]"}`} />;
  const { gate, comfy } = data;
  const mode = MODES[gate.effectiveMode];
  const free = comfy.devices[0]?.vramFree;
  return (
    <Cover id={mode.scene} height={big ? "min-h-[30rem] sm:min-h-[64dvh]" : "min-h-[19rem]"}>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div role="region" aria-label="Gate" className="max-w-2xl">
          <p className={`font-display leading-none font-extrabold text-balance ${big ? "text-5xl sm:text-7xl" : "text-3xl sm:text-4xl"}`}>{mode.title}</p>
          <p className={big ? "mt-4 text-lg" : "mt-2"}>{mode.effect} {gate.override ? "You set this by hand. It stays until you change it." : `Following the schedule, ${gate.weekday.replace(/^./, (l) => l.toUpperCase())} ${gate.localTime}.`} Your own jobs always run.</p>
          {big && comfy.ok && free !== undefined && <p className="mt-2">{(free / 1024 ** 3).toFixed(1)} GB of graphics memory is free.</p>}
          {!comfy.ok && <p className="mt-2 font-semibold text-bad">ComfyUI isn't answering, so no job can run. <Link href="/admin/programs" className="underline">Start it</Link></p>}
          {data.cardTakenBy && <p className="mt-2 font-semibold text-warn">{data.cardTakenBy} has the graphics card. Studio jobs wait until you <Link href="/admin/programs" className="underline">stop it</Link>.</p>}
        </div>
        <div role="group" aria-label="Gate mode" className="flex flex-wrap gap-1 rounded-xl bg-ink/85 p-1">
          {([null, ...Object.keys(MODES)] as Array<Mode | null>).map((m) => (
            <button key={m ?? "schedule"} aria-pressed={gate.override === m} disabled={change.isPending} onClick={() => change.mutate(m)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-dim transition active:scale-[0.97] hover:text-text aria-pressed:bg-text aria-pressed:text-ink">{m ? MODES[m].button : "Follow schedule"}</button>
          ))}
        </div>
      </div>
    </Cover>
  );
}

export default function Admin() {
  const [path] = useLocation();
  const signOut = useSignOut();
  const status = useStatus().data;
  const waiting: Record<string, number | undefined> = { people: status?.waitingPeople, queue: status?.counts.pending };
  const page = PAGES.find(([id]) => path === `/admin/${id}`);
  useEffect(() => { document.title = `${page?.[1] ?? "Dashboard"} | LocalField`; }, [page]);
  const links = PAGES.map(([id, name]) => ({
    href: `/admin/${id}`,
    name: <>{name}{waiting[id] ? <span className="ml-1.5 rounded-full bg-accent px-1.5 text-xs font-bold text-ink">{waiting[id]}<span className="sr-only"> waiting</span></span> : null}</>,
  }));
  return (
    <div className="min-h-dvh pb-16">
      <TopBar over home="/studio" label="Dashboard pages" links={links} current={path}><Button tone="quiet" onClick={() => signOut.mutate()}>Sign out</Button><Link href="/studio" className={button()}>Studio</Link></TopBar>
      <Gate big={path === "/admin/queue"} />
      <main id="main" tabIndex={-1} className="stage pt-6 outline-none">
        <Switch>
          {PAGES.map(([id, , Page]) => <Route key={id} path={`/admin/${id}`}><Page /></Route>)}
          <Route path="/admin"><Redirect to="/admin/queue" replace /></Route>
          <Route><Notice title="This page doesn't exist" /></Route>
        </Switch>
      </main>
    </div>
  );
}
