import { ArrowRight, Pause, Play, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useJobs, type Session } from "../api.ts";
import { AddToClaude, onlyOnPc } from "../claude.tsx";
import { Gallery } from "../media.tsx";
import { Scene } from "../scene.tsx";
import { Lives, Stories } from "../showcase.tsx";
import { TOOLS } from "../tools.ts";
import { Button, button } from "../ui.tsx";
import { enter, still, WIDE, WORLDS } from "../worlds.ts";

const TURN = 10_000;
/** What the big picture halfway down the page leads to. */
const WAYS: Array<[href: string, picture: string, title: string, about: string]> = [
  ["/create/video", "cloud-line", "Set a picture moving", "Five seconds, with the camera move you choose"],
  ["/characters", "ember-queen", "Keep the same face", "Save a character once, cast them anywhere"],
  ["/create/3d", "clay-kitchen", "Take something out of it", "One picture becomes a 3D model"],
  ["/create/voice", "noodle-robot", "Give it a voice", "Two voices, six moods"],
];

const Row = ({ title, about, href, all, children }: { title: string; about?: string; href?: string; all?: string; children: ReactNode }) => (
  <section>
    <div className="stage mb-4 flex items-end justify-between gap-4">
      <div><h2 className="font-display text-2xl leading-tight font-extrabold sm:text-3xl">{title}</h2>{about && <p className="mt-1 text-dim">{about}</p>}</div>
      {href && <Link href={href} className={button("quiet", "shrink-0")}>{all}</Link>}
    </div>
    {children}
  </section>
);

/** One small tile for a tool. Used where the page isn't about pictures. */
export const ToolTiles = () => (
  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
    {Object.entries(TOOLS).map(([id, { name, model, icon: Icon }]) => (
      <li key={id}><Link href={`/create/${id}`} className="panel flex h-full items-center gap-3 p-4 transition hover:border-edge hover:bg-raised active:scale-[0.98]"><Icon aria-hidden className="size-6 shrink-0 text-accent" /><span className="min-w-0"><strong className="block font-display">{name}</strong><span className="block truncate text-sm text-dim">{model}</span></span></Link></li>
    ))}
  </ul>
);

const ToolLink = ({ href, name, icon: Icon }: { href: string; name: string; icon: LucideIcon }) => (
  <Link href={href} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-ink/60 px-4 text-sm font-semibold transition hover:bg-text hover:text-ink active:scale-[0.97]"><Icon aria-hidden className="size-4" />{name}</Link>
);

/** The way in: one world fills the screen, the next ones wait along the bottom. */
function Arrival() {
  const [, go] = useLocation();
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const world = WIDE[at];
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setAt((at + 1) % WIDE.length), TURN);
    return () => clearTimeout(timer);
  }, [at, playing]);
  const describe = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const words = String(new FormData(e.currentTarget).get("words")).trim();
    go(`/create/image${words ? `?prompt=${encodeURIComponent(words)}` : ""}`);
  };
  return (
    <section aria-label="Worlds made here" className="under-bar relative isolate flex min-h-[max(40rem,100dvh)] animate-opening flex-col justify-end overflow-hidden">
      <div key={world.id} className="absolute inset-0 -z-10 animate-[arrive_900ms_ease-out_both]"><Scene id={world.id} play={playing ? "visible" : "never"} className="absolute inset-0" /></div>
      <div className="absolute inset-0 -z-10 bg-linear-to-t from-ink via-ink/25 via-40% to-transparent" />
      <div className="stage pt-40 pb-6 sm:pb-10">
        <div key={world.id} className="max-w-3xl animate-title [animation-delay:250ms]" aria-live={playing ? "off" : "polite"}>
          <h1 className="font-display text-5xl leading-[0.95] font-extrabold text-balance sm:text-7xl xl:text-8xl">{world.title}</h1>
          <p className="mt-4 text-lg sm:text-xl">{world.line}</p>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link href={enter(world)} className={button("main", "min-h-12 px-6 text-base")}>Step inside<ArrowRight aria-hidden className="size-5" /></Link>
          <Button className="min-h-12 border-transparent bg-ink/60" onClick={() => setPlaying(!playing)}>{playing ? <Pause aria-hidden className="size-4 fill-current" /> : <Play aria-hidden className="size-4 fill-current" />}{playing ? "Pause" : "Play"}</Button>
        </div>
        <div className="mt-8 grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-3">
            <form onSubmit={describe} className="flex max-w-3xl items-center gap-2 rounded-2xl border border-edge bg-ink/85 p-2 transition-colors focus-within:border-accent">
              <input name="words" aria-label="Describe your own world" placeholder="Or describe a world of your own" autoComplete="off" maxLength={3000} className="min-h-12 min-w-0 flex-1 bg-transparent px-3 text-base outline-none" />
              <Button type="submit" className="min-h-12 border-transparent">Make it</Button>
            </form>
            <nav aria-label="Tools" className="scroll-row -mx-4 gap-2 px-4 sm:mx-0 sm:px-0">{Object.entries(TOOLS).filter(([id]) => id !== "image").map(([id, { name, icon }]) => <ToolLink key={id} href={`/create/${id}`} name={name} icon={icon} />)}</nav>
          </div>
          <div role="group" aria-label="Choose a world" className="grid grid-cols-6 gap-2 lg:w-[34rem]">
            {WIDE.map((w, i) => (
              <button key={w.id} aria-label={w.title} aria-pressed={i === at} onClick={() => { setAt(i); setPlaying(playing); }} className="relative aspect-video overflow-hidden rounded-md opacity-60 ring-accent transition hover:opacity-100 aria-pressed:opacity-100 aria-pressed:ring-2">
                <img src={still(w.id)} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function Home({ session }: { session: Session }) {
  const jobs = (useJobs().data ?? []).filter((j) => j.outputs.length || ["running", "approved", "pending"].includes(j.status));
  const feature = WORLDS.find((w) => w.id === "last-stage")!;
  return (
    <div className="space-y-16 pb-16 sm:space-y-24">
      <Arrival />
      <Stories about="All of them came out of this studio. Open one, change a word, and it's a different film." />
      <section className="stage grid gap-3 lg:grid-cols-[2.1fr_1fr]">
        <Link href="/create/video" className="group relative isolate flex min-h-[26rem] flex-col justify-end overflow-hidden rounded-2xl sm:min-h-[36rem]">
          <Scene id={feature.id} play="visible" className="absolute inset-0 -z-10" />
          <span className="absolute inset-0 -z-10 bg-linear-to-t from-ink via-ink/20 to-transparent" />
          <span className="p-5 sm:p-8"><strong className="block max-w-xl font-display text-4xl leading-none font-extrabold sm:text-6xl">Say action</strong><span className="mt-3 block max-w-md text-lg">Start from a picture or a sentence, pick a camera move, and watch it go.</span><span className={button("main", "mt-5")}>Make a clip</span></span>
        </Link>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {WAYS.map(([href, picture, title, about]) => (
            <li key={href}><Link href={href} className="group relative isolate flex h-full min-h-32 flex-col justify-end overflow-hidden rounded-xl p-4">
              <Scene id={picture} className="absolute inset-0 -z-10" /><span className="absolute inset-0 -z-10 bg-linear-to-r from-ink via-ink/65 to-ink/10" />
              <strong className="font-display text-xl leading-tight font-extrabold">{title}</strong><span className="mt-1 max-w-56 text-sm">{about}</span>
            </Link></li>
          ))}
        </ul>
      </section>
      <Lives />
      {jobs.length > 0 && <Row title="Your worlds so far" href="/create" all="See everything"><div className="stage"><Gallery jobs={jobs.slice(0, 9)} /></div></Row>}
      <section className="relative isolate overflow-hidden">
        <Scene id="drowned-bells" play="visible" className="absolute inset-0 -z-10" />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-ink/90 via-ink/20 to-transparent" />
        <div className="absolute -inset-px -z-10 bg-linear-to-b from-ink via-transparent via-30% to-ink" />
        <div className="stage flex min-h-[80dvh] flex-col justify-center py-24">
          <h2 className="max-w-2xl font-display text-4xl leading-none font-extrabold sm:text-6xl">Let Claude direct the whole film</h2>
          <p className="mt-4 max-w-lg text-lg">Connect your AI app and ask for a story. It casts the characters, shoots every scene, records the voices and plans the edit, all with the models in this studio.</p>
          <div className="mt-7 flex flex-wrap gap-3">{onlyOnPc(session.mcpUrl) ? <Link href="/connect" className={button("main", "min-h-12 px-6")}>Connect an app</Link> : <><AddToClaude url={session.mcpUrl} /><Link href="/connect" className={button("plain", "min-h-12 border-transparent bg-ink/60 px-6")}>Help and other apps</Link></>}<Link href="/skills" className={button("plain", "min-h-12 border-transparent bg-ink/60 px-6")}>See what it can do</Link></div>
        </div>
      </section>
    </div>
  );
}
