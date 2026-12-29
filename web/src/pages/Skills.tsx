import { useQuery } from "@tanstack/react-query";
import { Box, Clapperboard, Gamepad2, Hammer, Image, Sparkles, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { Link } from "wouter";
import { Cover } from "../scene.tsx";
import { button, Copy, Loading, Notice } from "../ui.tsx";

interface Skill { name: string; description: string; files: string[]; title: string; group: string; about: string; example: string }
const ICONS: Record<string, LucideIcon> = { Films: Clapperboard, Pictures: Image, "3D": Box, Games: Gamepad2, "Set up": Hammer };
const ORDER = Object.keys(ICONS);

const first = (s: Skill) => s.description.startsWith("Start here");

const useSkills = () => useQuery({ queryKey: ["skills"], staleTime: Infinity, queryFn: async () => {
  const list = (await (await fetch("/skills/index.json")).json()) as Skill[];
  return list.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || Number(first(b)) - Number(first(a)) || b.title.localeCompare(a.title));
} });

/** What to paste into an agent that isn't connected. It can read the files by itself. */
const handOver = ({ name, title, files }: Skill) => `Add the skill "${title}" to your skills, then tell me it's ready. Its files are:\n${files.map((f) => `${location.origin}/skills/${name}/${f}`).join("\n")}`;

/** Every skill. Short on the front pages, with an example and a way to add it on its own page. */
export function SkillList({ short = false }: { short?: boolean }) {
  const { data, error } = useSkills();
  if (error) return <Notice title="The skills couldn't load">Reload the page to try again.</Notice>;
  if (!data) return <Loading rows={2} className="h-36" />;
  return (
    <ul className={`grid gap-3 sm:grid-cols-2 ${short ? "lg:grid-cols-4" : ""}`}>
      {data.map((s) => {
        const Icon = ICONS[s.group] ?? Sparkles;
        const head = <><span className="flex items-center gap-2 text-sm text-dim"><Icon aria-hidden className="size-5 text-accent" />{s.group}</span><h3 className={short ? "mt-3" : "mt-3 text-xl"}>{s.title}</h3><p className={`mt-1 text-dim ${short ? "text-sm" : ""}`}>{s.about}</p></>;
        if (short) return <li key={s.name}><Link href={`/skills#${s.name}`} className="panel block h-full p-4 transition hover:border-edge hover:bg-raised active:scale-[0.98]">{head}</Link></li>;
        return (
          <li key={s.name} id={s.name} className="panel flex scroll-mt-28 flex-col p-5 target:border-accent">
            {head}
            <p className="mt-4 mb-5 rounded-lg bg-ink px-4 py-3"><span className="block text-sm text-dim">Ask for</span>{s.example}</p>
            <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2"><Copy text={s.example} label="Copy example" /><Copy text={handOver(s)} label="Copy to add by hand" /><a href={`/skills/${s.name}/SKILL.md`} className="py-2 text-sm underline">Read it</a></div>
          </li>
        );
      })}
    </ul>
  );
}

const WAYS = [
  ["Connect your app", "Connecting LocalField brings every skill along. Then just ask for what you want, and the app picks the skill."],
  ["Or pick one yourself", "In Claude Code, type / and look for localfield. Each skill is in that list."],
  ["Or add one by hand", "For an agent that isn't connected, press \"Copy to add by hand\" on a skill and paste it into the chat."],
];

export function Skills() {
  const ready = Boolean(useSkills().data);
  useEffect(() => { document.title = "Skills | LocalField"; }, []);
  // The list isn't there yet when the browser looks for the part after #.
  useEffect(() => { if (ready && location.hash) { const { hash } = location; location.replace(hash); } }, [ready]);
  return (
    <><Cover id="paper-town"><h1 className="headline">Skills</h1><p className="mt-3 max-w-xl text-lg">Guides that teach your AI app to make a whole piece, such as a film, a set of ads or a game, with the tools in this studio.</p></Cover>
    <div className="stage space-y-12 pt-4 pb-16">
      <section>
        <h2 className="mb-4">How to add them</h2>
        <ol className="grid gap-x-8 gap-y-6 md:grid-cols-3">{WAYS.map(([title, text]) => <li key={title} className="border-t border-line pt-4"><h3>{title}</h3><p className="mt-1 text-dim">{text}</p></li>)}</ol>
        <Link href="/connect" className={button("main", "mt-6")}>Connect an app</Link>
      </section>
      <section><h2 className="mb-4">All skills</h2><SkillList /></section>
    </div></>
  );
}
