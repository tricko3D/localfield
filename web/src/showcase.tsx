import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { APPS } from "../../src/presets.ts";
import { Scene } from "./scene.tsx";
import { tile } from "./tiles.ts";
import { button } from "./ui.tsx";
import { enter, TALL } from "./worlds.ts";

/** The parts of the front pages that show what the studio can do. On the public page they lead nowhere. */
/** Apps whose example starts from the same photo, so people can watch it change. */
const LIVES = ["relight", "outfit-swap", "new-place", "restyle", "figurine", "headshot", "color-grade", "new-angle", "nine-shots", "character-sheet"];

export function Stories({ about, open = true }: { about: string; open?: boolean }) {
  const look = "group relative block aspect-[9/15] w-[62vw] max-w-72 shrink-0 snap-start overflow-hidden rounded-xl sm:w-72 xl:w-[calc((100vw-6rem)/5.4)] xl:max-w-96";
  return (
    <section>
      <div className="stage mb-4"><h2 className="font-display text-2xl leading-tight font-extrabold sm:text-3xl">{open ? "Pick a story and make it yours" : "Films that don't exist yet"}</h2><p className="mt-1 text-dim">{about}</p></div>
      <ul tabIndex={open ? undefined : 0} aria-label="Stories" className="reel pb-2">
        {TALL.map((world) => {
          const inside = <><Scene id={world.id} className="absolute inset-0 transition-transform duration-700 group-hover:scale-[1.04]" /><span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-ink via-ink/70 to-transparent p-4 pt-20"><strong className="block font-display text-3xl leading-none font-extrabold text-balance">{world.title}</strong><span className="mt-2 block text-sm">{world.line}</span></span></>;
          return <li key={world.id} className="contents">{open ? <Link href={enter(world)} className={look}>{inside}</Link> : <div className={look}>{inside}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

const Row = ({ app, open, onPick, className, children }: { app: string; open: boolean; onPick(): void; className: string; children: ReactNode }) =>
  open ? <Link href={`/create/app/${app}`} onPointerEnter={onPick} onFocus={onPick} className={className}>{children}</Link>
    : <button type="button" onPointerEnter={onPick} onFocus={onPick} onClick={onPick} className={className}>{children}</button>;

/** One photo that turns into something else for every app you point at. */
export function Lives({ open = true }: { open?: boolean }) {
  const [id, setId] = useState(LIVES[0]);
  return (
    <section className="stage grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <div className="relative mx-auto aspect-[4/5] w-full max-w-xl overflow-hidden rounded-2xl lg:max-h-[88dvh]">
        {LIVES.map((each) => <img key={each} src={tile(each)} alt="" loading="lazy" className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${each === id ? "" : "opacity-0"}`} />)}
        <figure className="absolute bottom-3 left-3 w-24 overflow-hidden rounded-lg bg-ink shadow-pop sm:w-28"><img src={tile("original")} alt="A person in a yellow raincoat by a harbor" loading="lazy" className="aspect-[4/5] w-full object-cover" /><figcaption className="px-2 py-1 text-xs">The photo</figcaption></figure>
      </div>
      <div>
        <h2 className="font-display text-4xl leading-none font-extrabold sm:text-5xl">One photo, any life</h2>
        <p className="mt-4 max-w-md text-lg text-dim">Drop in a picture and pick what happens to it.</p>
        <ul className="mt-6">
          {LIVES.map((each) => APPS.find((a) => a.id === each)!).map((app) => (
            <li key={app.id}><Row app={app.id} onPick={() => setId(app.id)} open={open} className={`flex min-h-12 w-full items-baseline justify-between gap-4 border-b border-line py-2 text-left transition-colors ${app.id === id ? "text-text" : "text-dim"}`}><strong className="font-display text-2xl font-extrabold sm:text-3xl">{app.name}</strong><span className={`text-right text-sm transition-opacity ${app.id === id ? "" : "lg:opacity-0"}`}>{app.about}</span></Row></li>
          ))}
        </ul>
        {open ? <Link href="/apps" className={button("plain", "mt-6")}>All {APPS.length} apps</Link> : <p className="mt-6 text-dim">And {APPS.length - LIVES.length} more, for products, posters and sketches.</p>}
      </div>
    </section>
  );
}

