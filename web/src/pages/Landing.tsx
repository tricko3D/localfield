import { useEffect, type ReactNode } from "react";
import { Link } from "wouter";
import type { Session } from "../api.ts";
import { AddToClaude, onlyOnPc } from "../claude.tsx";
import { Cover, Scene } from "../scene.tsx";
import { Lives, Stories } from "../showcase.tsx";
import { BUILD_PROMPT, REPO_URL } from "../site.ts";
import { TOOLS } from "../tools.ts";
import { button, Copy, TopBar } from "../ui.tsx";
import { SkillList } from "./Skills.tsx";

const LINKS = [{ href: "/skills", name: "Skills" }];

/** The public pages share a bar, with the way in on the right. */
export function PublicPage({ session, current, over, children }: { session: Session; current?: string; over?: boolean; children: ReactNode }) {
  return (
    <>
      <TopBar over={over} label="Pages" links={LINKS} current={current}>
        <a href={REPO_URL} target="_blank" rel="noreferrer" className={button("quiet", "max-sm:hidden")}>GitHub</a>
        <Link href="/studio" className={button()}>{session.state === "member" ? "Open studio" : "Sign in"}</Link>
      </TopBar>
      <main id="main" tabIndex={-1} className="outline-none">{children}</main>
      <footer className="stage flex flex-wrap justify-between gap-3 border-t border-line py-8 text-sm text-dim">
        <p>LocalField is open source under the MIT license. It isn't connected to or endorsed by Higgsfield.</p>
        <p className="flex gap-4"><a href="/llms.txt" className="underline">For AI agents</a><a href={REPO_URL} target="_blank" rel="noreferrer" className="underline">Source code</a></p>
      </footer>
    </>
  );
}

export function Landing({ session }: { session: Session }) {
  useEffect(() => { document.title = "LocalField, a film studio on your own PC"; }, []);
  return (
    <PublicPage session={session} over>
      <Cover id="harbor-whale" height="min-h-[max(38rem,100dvh)]">
        <h1 className="headline max-w-4xl xl:text-8xl">A film studio on your own PC</h1>
        <p className="mt-5 max-w-xl text-lg">Everyone runs a studio on their own graphics card and shares it with friends. Pictures, clips, voices and 3D, all made with models that run on that card.</p>
        <div className="mt-7 flex flex-wrap gap-3"><a href="#build" className={button("main", "min-h-12 px-6 text-base")}>Build your own</a><Link href="/studio" className={button("plain", "min-h-12 border-transparent bg-ink/60 px-6 text-base")}>{session.state === "member" ? "Open this studio" : "I have an invite"}</Link></div>
      </Cover>

      <div className="space-y-16 py-16 sm:space-y-24">
        <Stories open={session.state === "member"} about="Every picture and clip on this page was made by LocalField itself, on one graphics card." />

        <section className="stage grid gap-3 lg:grid-cols-[2.1fr_1fr]">
          <div className="relative isolate flex min-h-[26rem] flex-col justify-end overflow-hidden rounded-2xl p-5 sm:min-h-[36rem] sm:p-8">
            <Scene id="last-stage" play="visible" className="absolute inset-0 -z-10" /><div className="absolute inset-0 -z-10 bg-linear-to-t from-ink via-ink/20 to-transparent" />
            <h2 className="max-w-xl font-display text-4xl leading-none font-extrabold sm:text-6xl">Seven tools, one card</h2>
            <p className="mt-3 max-w-md text-lg">Start with a sentence. Turn it into a picture, set it moving, give it a voice.</p>
          </div>
          <ul className="flex flex-col justify-between">
            {Object.values(TOOLS).map(({ name, about, model, icon: Icon }) => (
              <li key={name} className="flex flex-1 items-center gap-4 border-b border-line py-3 last:border-0"><Icon aria-hidden className="size-6 shrink-0 text-accent" /><span className="min-w-0"><strong className="font-display text-xl font-extrabold">{name}</strong><span className="block text-sm text-dim">{about}, with {model}</span></span></li>
            ))}
          </ul>
        </section>

        <Lives open={session.state === "member"} />

        <section className="relative isolate overflow-hidden">
          <Scene id="drowned-bells" play="visible" className="absolute inset-0 -z-10" />
          <div className="absolute inset-0 -z-10 bg-linear-to-r from-ink/90 via-ink/20 to-transparent" /><div className="absolute -inset-px -z-10 bg-linear-to-b from-ink via-transparent via-30% to-ink" />
          <div className="stage flex min-h-[80dvh] flex-col justify-center py-24">
            <h2 className="max-w-2xl font-display text-4xl leading-none font-extrabold sm:text-6xl">Let your AI app direct the whole film</h2>
            <p className="mt-4 max-w-lg text-lg">LocalField is also an MCP server. Claude, Codex, Cursor and other apps can use every tool, and come with skills for films, ads, repeating characters and game models.</p>
            <p className="mt-3 max-w-lg text-lg">Friends open an invite link, sign in with GitHub and press Allow. Nobody copies a key.</p>
            {!onlyOnPc(session.mcpUrl) && <><div className="mt-7 flex flex-wrap gap-3"><AddToClaude url={session.mcpUrl} /><Link href="/connect" className={button("plain", "min-h-12 border-transparent bg-ink/60 px-6")}>Help and other apps</Link></div>
            <p className="mt-3 max-w-lg text-sm">{session.state === "member" ? "Press Add, then Connect, then Allow." : "This connects to this studio, so you need its owner's invite. Press Add, then Connect, sign in with GitHub and press Allow."}</p></>}
          </div>
        </section>

        <section className="stage">
          <h2 className="font-display text-2xl leading-tight font-extrabold sm:text-3xl">Skills your agent learns</h2>
          <p className="mt-1 mb-6 max-w-2xl text-dim">A skill is a guide for making a whole piece, not one picture. Your AI app gets them all when you connect it.</p>
          <SkillList short />
          <Link href="/skills" className={button("plain", "mt-6")}>How to add them</Link>
        </section>

        <section id="build" className="relative isolate scroll-mt-14 overflow-hidden">
          <Scene id="paper-town" play="visible" className="absolute inset-0 -z-10" />
          <div className="absolute inset-0 -z-10 bg-ink/45" /><div className="absolute -inset-px -z-10 bg-linear-to-b from-ink via-transparent via-30% to-ink" />
          <div className="stage py-28">
            <h2 className="max-w-3xl font-display text-4xl leading-none font-extrabold sm:text-6xl">Build your own with your AI agent</h2>
            <p className="mt-4 max-w-2xl text-lg">Paste this into Claude Code, Codex or another agent that can use your computer. It checks your graphics card, then sets everything up with you and asks before each choice.</p>
            <div className="mt-6 max-w-3xl rounded-2xl border border-accent bg-ink p-4 sm:p-5"><p className="mb-4 text-lg wrap-anywhere">{BUILD_PROMPT}</p><Copy text={BUILD_PROMPT} label="Copy for your agent" /></div>
            <dl className="mt-10 grid max-w-5xl gap-6 sm:grid-cols-3">
              <div><dt className="font-semibold">You need</dt><dd className="mt-1">An NVIDIA card with 12 GB of memory, 32 GB of RAM and about 75 GB of free space for every tool. Fewer tools need less.</dd></div>
              <div><dt className="font-semibold">To share it</dt><dd className="mt-1">A domain on a free Cloudflare account and a GitHub account. Skip this if it's only for you.</dd></div>
              <div><dt className="font-semibold">It costs</dt><dd className="mt-1">Electricity. Cloud models through OpenRouter are optional. The picture model's license rules out commercial use.</dd></div>
            </dl>
          </div>
        </section>
      </div>
    </PublicPage>
  );
}
