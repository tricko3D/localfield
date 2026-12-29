import { useSearchParams } from "wouter";
import { APPS } from "../../../src/presets.ts";
import { Cover } from "../scene.tsx";
import { PictureCard } from "../ui.tsx";
import { ToolTiles } from "./Home.tsx";

export function Apps() {
  const from = useSearchParams()[0].get("from");
  const query = from ? `?from=${encodeURIComponent(from)}` : "";
  return (
    <><Cover id="lantern-walker"><h1 className="headline">Apps</h1><p className="mt-3 max-w-xl text-lg">{from ? "Choose what to do with your picture." : "Give an app a picture. It already knows what to ask the model."}</p></Cover>
    <div className="stage space-y-14 pt-4 pb-16">
      {(["Camera", "Look", "People", "Products"] as const).map((group) => (
        <section key={group}>
          <h2 className="mb-4 font-display text-2xl font-extrabold sm:text-3xl">{group}</h2>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">{APPS.filter((a) => a.group === group).map((a) => <li key={a.id}><PictureCard href={`/create/app/${a.id}${query}`} picture={a.id} title={a.name} about={a.about} shape="aspect-[4/5]" /></li>)}</ul>
        </section>
      ))}
      {!from && <section><h2 className="mb-4 font-display text-2xl font-extrabold sm:text-3xl">Tools</h2><ToolTiles /></section>}
    </div></>
  );
}
