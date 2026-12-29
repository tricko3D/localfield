import { Aperture, CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "wouter";
import { APPS, CINEMA, MOTIONS, SECONDS, SHAPES, TONES, VOICES, type StudioApp } from "../../../src/presets.ts";
import { api, isBusy, useAction, useCast, useCloudModels, useJobs, type CloudModel, type Job, type Session } from "../api.ts";
import { Gallery } from "../media.tsx";
import { tile } from "../tiles.ts";
import { TOOLS, type Tool } from "../tools.ts";
import { Button, Dialog, Loading, Notice, Setting, type Option } from "../ui.tsx";
import { PictureSlot, preview } from "./PictureSlot.tsx";

const GATE: Partial<Record<Session["gate"], string>> = { manual: "The owner approves each job before it runs.", hours: "Jobs run during the owner's opening hours. Outside them they wait.", closed: "The studio is closed right now, so new jobs are refused. Try again later." };
const START: Record<string, string> = { shape: "16:9", count: "1", seconds: "3", quality: "draft", voice: "Female", tone: "normal", detail: "draft", times: "2" };
const HOW_MANY: Option = { key: "count", label: "How many", options: ["1", "2", "3", "4"], names: { "1": "1 picture", "2": "2 pictures", "3": "3 pictures", "4": "4 pictures" } };
const SHAPE: Option = { key: "shape", label: "Shape", options: Object.keys(SHAPES) };

/** The settings each tool shows when it runs on this PC. */
const LOCAL: Record<string, Option[]> = {
  image: [SHAPE, HOW_MANY],
  edit: [HOW_MANY],
  video: [
    { key: "motion", label: "Camera move", none: "Let the model decide", options: Object.keys(MOTIONS) },
    { key: "seconds", label: "Length", options: Object.keys(SECONDS), names: Object.fromEntries(Object.keys(SECONDS).map((s) => [s, `${s} s`])) },
    { key: "frame", label: "Shape", options: ["Wide", "Tall"] },
    { key: "quality", label: "Quality", options: ["draft", "full"], names: { draft: "Draft, 480p", full: "Full, 720p" } },
  ],
  voice: [{ key: "voice", label: "Voice", options: Object.keys(VOICES) }, { key: "tone", label: "Tone", options: TONES }],
  "3d": [{ key: "detail", label: "Detail", options: ["draft", "high"], names: { draft: "Draft, about 1 min", high: "High, about 5 min" } }],
  enlarge: [{ key: "times", label: "Size", options: ["2", "4"], names: { "2": "2 times", "4": "4 times" } }],
};
/** The settings of an OpenRouter model, from what that model says it accepts. */
const cloudOptions = (model: CloudModel): Option[] =>
  [
    { key: "cloudShape", label: "Shape", none: "Default", options: model.shapes },
    { key: "size", label: "Resolution", none: "Default", options: model.sizes },
    { key: "cloudSeconds", label: "Length", none: "Default", options: model.seconds.map(String), names: Object.fromEntries(model.seconds.map((s) => [s, `${s} s`])) },
    { key: "sound", label: "Sound", none: "Off", options: model.sound ? ["yes"] : [], names: { yes: "On" } },
  ].filter((o) => o.options.length > 0);

const WORDS: Record<string, { label: string; example: string; max?: number }> = {
  image: { label: "Prompt", example: "Who or what is in the picture, where they are and what they're doing" },
  edit: { label: "What should change?", example: "Make it winter, with snow on the roof" },
  video: { label: "What happens?", example: "She turns toward the sea and smiles as the wind lifts her hood" },
  voice: { label: "What should it say?", example: "English works best", max: 1500 },
};
const HINTS: Record<string, string> = { video: "Clips have no sound. Five seconds took about 2 minutes as a draft and 7 in full quality on a 12 GB card.", "3d": "Use one whole object, seen from a front corner, on a plain background.", cutout: "You get the subject on a transparent background." };

function CameraKit({ value, onChange }: { value: Record<string, string>; onChange(value: Record<string, string>): void }) {
  const [open, setOpen] = useState(false);
  const picked = Object.values(value).filter(Boolean);
  return (
    <>
      <Button className={`shrink-0 px-3 font-medium ${picked.length ? "border-accent" : ""}`} onClick={() => setOpen(true)}><Aperture aria-hidden className="size-4" /><span className="max-w-56 truncate">{picked.length ? picked.join(", ") : "Camera and light"}</span></Button>
      {open && (
        <Dialog title="Camera and light" onClose={() => setOpen(false)}>
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(CINEMA).map(([key, { label, choices }]) => <Setting key={key} option={{ key, label, none: "Any", options: Object.keys(choices) }} value={value[key] ?? ""} onChange={(v) => onChange({ ...value, [key]: v })} />)}
          </div>
          <div className="mt-5 flex gap-2"><Button tone="main" className="flex-1" onClick={() => setOpen(false)}>Done</Button><Button onClick={() => onChange({})}>Clear</Button></div>
        </Dialog>
      )}
    </>
  );
}

function Results({ title, children }: { /** Set where the page has no visible title once there is work to show. */ title?: string; children?: ReactNode }) {
  const jobs = useJobs();
  const busy = jobs.data?.filter(isBusy).length ?? 0;
  if (jobs.error) return <Notice title="Your work couldn't load">{jobs.error.message}</Notice>;
  if (!jobs.data) return <div className="grid grid-cols-2 gap-3 md:grid-cols-3">{[1, 2, 3].map((i) => <Loading key={i} rows={1} className="aspect-square" />)}</div>;
  if (!jobs.data.length) return <>{children}</>;
  return (
    <>
    {title && <h1 className="sr-only">{title}</h1>}
    <section id="results" aria-label="Your work" className="min-w-0 scroll-mt-28">
      <div className="mb-3 flex items-baseline justify-between"><h2>Your work</h2>{busy > 0 && <p className="text-sm text-dim" role="status">{busy} on the way</p>}</div>
      <Gallery jobs={jobs.data} />
    </section>
    </>
  );
}

export function Create({ tool, app: appId, session }: { tool: string; app?: string; session: Session }) {
  const app = APPS.find((a) => a.id === appId);
  const about = app ? { ...TOOLS.edit, name: app.name, action: "Run", headline: undefined } : TOOLS[tool];
  if (!about || (tool === "app" && !app)) return <div className="shell pt-10"><Notice title="This tool doesn't exist"><Link href="/create" className="underline">Go to Create</Link></Notice></div>;
  return <Workbench tool={tool} app={app} about={about} session={session} />;
}

function Workbench({ tool, app, about, session }: { tool: string; app?: StudioApp; about: Omit<Tool, "headline"> & { headline?: [string, string] }; session: Session }) {
  const [search] = useSearchParams();
  const cast = useCast().data ?? [];
  const [prompt, setPrompt] = useState(search.get("prompt") ?? "");
  const [pictures, setPictures] = useState<(string | undefined)[]>([search.get("from") ?? undefined]);
  const [cinema, setCinema] = useState<Record<string, string>>({});
  const [picks, setPicks] = useState<Record<string, string>>({ ...START, ...(SHAPES[search.get("shape") ?? ""] ? { shape: search.get("shape")! } : {}), frame: "Wide", ...(app ? { shape: "4:5", option: app.options?.[0] ?? "" } : {}), character: search.get("character") ?? "" });
  const pick = (key: string, value: string) => setPicks((old) => ({ ...old, [key]: value }));
  const dock = Boolean(about.headline);

  const firstFrame = tool === "video" ? pictures[0] : undefined;
  useEffect(() => {
    if (!firstFrame) return;
    const image = new Image();
    image.onload = () => pick("frame", image.height > image.width ? "Tall" : "Wide");
    image.src = preview(firstFrame) ?? "";
  }, [firstFrame]);

  // OpenRouter models, for the owner once it is connected.
  const modelKind = tool === "video" ? "video" : tool === "image" || tool === "edit" ? "image" : null;
  const cloudList = useCloudModels(session.tools["openrouter-image"] === true && modelKind !== null);
  const models = cloudList.data?.filter((m) => m.kind === modelKind && (tool !== "edit" || m.pictures.max > 0) && (tool !== "image" || m.pictures.min === 0)) ?? [];
  const model = models.find((m) => m.id === picks.model);
  const cloud = model && { model: model.id, ...(picks.cloudShape ? { shape: picks.cloudShape } : {}), ...(picks.size ? { size: picks.size } : {}), ...(picks.cloudSeconds ? { seconds: Number(picks.cloudSeconds) } : {}), ...(model.sound ? { sound: picks.sound === "yes" } : {}) };

  const chosen = pictures.filter((p): p is string => Boolean(p)).slice(0, model?.pictures.max);
  const takesPeople = tool === "image" && cast.length > 0 && (!model || model.pictures.max >= (cast.find((m) => m.id === picks.character)?.images ?? 1));
  const slots = app?.pictures ?? { image: [], edit: chosen.length && (model?.pictures.max ?? 2) > 1 ? ["Picture", "Second picture (optional)"] : ["Picture"], video: model?.pictures.max === 0 ? [] : [model?.pictures.min ? "First frame" : "First frame (optional)"], voice: [], "3d": ["Picture of one object"] }[tool] ?? ["Picture"];
  const options: Option[] = [
    ...(models.length ? [{ key: "model", label: "Model", none: `${about.model}, on this PC`, options: models.map((m) => m.id), names: Object.fromEntries(models.map((m) => [m.id, `${m.name}, OpenRouter`])) }] : []),
    ...(app ? [...(app.options ? [{ key: "option", label: "Choose", options: app.options }] : []), ...(app.shape === "pick" ? [SHAPE] : [])] : model ? [...cloudOptions(model), ...(modelKind === "image" ? [HOW_MANY] : [])] : (LOCAL[tool] ?? [])),
    ...(takesPeople ? [{ key: "character", label: "Character", none: "Nobody", options: cast.map((m) => m.id), names: Object.fromEntries(cast.map((m) => [m.id, m.name])) }] : []),
  ];
  const text = app ? app.text && { label: app.text.label + (app.text.optional ? " (optional)" : ""), example: "", max: 400 } : WORDS[tool];

  const body = (): Record<string, unknown> => {
    const count = Number(picks.count);
    switch (tool) {
      case "image": return { tool, prompt, shape: picks.shape, count, cinema: Object.fromEntries(Object.entries(cinema).filter(([, v]) => v)), ...(picks.character && takesPeople ? { character: picks.character } : {}) };
      case "edit": return { tool, prompt, pictures: chosen, count };
      case "app": return { tool, app: app!.id, pictures: chosen, text: prompt, shape: picks.shape, ...(picks.option ? { option: picks.option } : {}) };
      case "video": return { tool, prompt, seconds: picks.seconds, quality: picks.quality, tall: picks.frame === "Tall", ...(picks.motion ? { motion: picks.motion } : {}), ...(chosen[0] ? { picture: chosen[0] } : {}) };
      case "voice": return { tool, text: prompt, voice: picks.voice, tone: picks.tone };
      case "3d": return { tool, picture: chosen[0], detail: picks.detail };
      case "enlarge": return { tool, picture: chosen[0], times: Number(picks.times) };
      default: return { tool, picture: chosen[0] };
    }
  };
  const make = useAction(async () => {
    const { stopped } = await api<{ jobs: Job[]; stopped?: string }>("/api/app/create", "POST", { ...body(), ...(cloud ? { cloud } : {}) });
    if (matchMedia("(max-width: 1023px)").matches) document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
    if (stopped) throw new Error(`Only part of the set was started: ${stopped}`);
  }, ["jobs", "session"]);

  const off = !model && session.tools[about.needs] !== true;
  const needsWords = Boolean(text) && !app?.text?.optional;
  const needsPictures = app?.pictures.length ?? (["edit", "3d", "cutout", "enlarge"].includes(tool) ? 1 : (model?.pictures.min ?? 0));
  const missing = chosen.length < needsPictures ? (needsPictures > 1 ? `Add ${needsPictures} pictures first.` : "Add a picture first.") : needsWords && !prompt.trim() ? (tool === "voice" ? "Write what it should say first." : "Describe what you want first.") : "";
  const [asked, setAsked] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (off || session.blocked || make.isPending) return;
    setAsked(Boolean(missing));
    if (!missing) make.mutate();
    else if (chosen.length >= needsPictures) document.getElementById("words")?.focus();
  };

  const settings = options.map((o) => <Setting key={o.key} option={o} value={picks[o.key] ?? ""} chip={dock} onChange={(v) => pick(o.key, v)} />);
  const pictureSlots = slots.map((label, i) => <PictureSlot key={i} label={label} small={dock} value={pictures[i]} onChange={(ref) => setPictures((old) => { const next = [...old]; next[i] = ref; return next; })} />);
  const rule = session.askFirst && session.gate !== "closed" ? "manual" : session.gate;
  const go = <Button type="submit" tone="main" className={dock ? "min-h-12 shrink-0 px-6" : "min-h-12 w-full"} disabled={off || session.blocked} busy={make.isPending}>{make.isPending ? "Starting" : about.action}</Button>;
  const notes = (
    <>
      {asked && missing && <p id="missing" role="alert" className="flex items-center gap-2 text-sm font-medium text-warn"><CircleAlert aria-hidden className="size-4 shrink-0" />{missing}</p>}
      {off && <p className="rounded-lg bg-accent-dim p-3 text-sm">This tool is switched off.{session.owner && <> Turn it on in the <Link href="/admin/templates" className="underline">dashboard</Link>.</>}</p>}
      {cloudList.error && <p className="text-sm text-bad">The OpenRouter models couldn't load: {cloudList.error.message}</p>}
      {model && <p className="text-sm text-dim">Your prompt and pictures go to OpenRouter, and each result costs credit. <a href={`https://openrouter.ai/${model.id}`} target="_blank" rel="noreferrer" className="underline">See the price</a></p>}
      {!session.owner && GATE[rule] && <p className="text-sm text-dim">{GATE[rule]}</p>}
    </>
  );
  const promptBox = text && <textarea id="words" aria-label={text.label} aria-describedby={asked && missing ? "missing" : undefined} rows={dock ? 2 : 4} maxLength={text.max ?? 3000} placeholder={text.example} value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (dock && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }}
    className={dock ? "min-h-16 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-base outline-none" : "field resize-y"} />;

  if (dock) {
    return (
      <>
        <div className="stage flex-1 pt-8 pb-10">
          <Results title={about.name}>
            <div className="grid min-h-[50dvh] place-items-center py-10 text-center">
              <div>
                {tile(tool) && <img src={tile(tool)} alt="" className="mx-auto mb-8 aspect-video w-72 rounded-2xl object-cover object-[50%_25%] sm:w-96" />}
                <h1 className="headline">{about.headline![0]}<span className="block">{about.headline![1]}</span></h1>
                {tool === "image" && !prompt && <Button className="mt-6" onClick={() => setPrompt("A baker carries a tray of bread through a narrow street at dawn, steam rising, warm shop windows")}>Try an example prompt</Button>}
              </div>
            </div>
          </Results>
        </div>
        <div className="sticky bottom-0 z-10 bg-linear-to-t from-ink from-60% to-transparent pt-6 pb-3 sm:pb-5">
          <form className="shell max-w-5xl" onSubmit={submit}>
            <div className="space-y-2 rounded-2xl border border-edge bg-panel p-3 shadow-pop transition-colors focus-within:border-accent">
              {notes}
              <div className="flex gap-3">{pictureSlots}{promptBox}</div>
              <div className="flex gap-3 max-sm:flex-col sm:items-center">
                <div className="scroll-row min-w-0 flex-1 gap-2">{settings}{tool === "image" && <CameraKit value={cinema} onChange={setCinema} />}</div>
                {go}
              </div>
            </div>
          </form>
        </div>
      </>
    );
  }

  const cover = app?.id ?? tool;
  return (
    <div className="stage grid gap-6 py-6 lg:grid-cols-[23rem_1fr]">
      <form className="panel flex flex-col lg:sticky lg:top-18 lg:max-h-[calc(100dvh-6rem)] lg:self-start" onSubmit={submit}>
        <div className="space-y-5 overflow-y-auto p-3">
          <div className="relative overflow-hidden rounded-xl bg-raised">
            {tile(cover) && <img src={tile(cover)} alt="" className="aspect-[5/2] w-full object-cover object-[50%_25%]" />}
            <div className="bg-raised p-3"><h1 className="text-lg">{about.name}</h1><p className="text-sm text-dim">{app ? app.about : about.about}</p></div>
          </div>
          <div className="space-y-5 px-1">
            {pictureSlots}
            {text && <div className="space-y-1.5 text-sm"><p className="font-semibold">{text.label}</p>{promptBox}</div>}
            {settings}
            {!model && HINTS[tool] && <p className="text-sm text-dim">{HINTS[tool]}</p>}
            {notes}
          </div>
        </div>
        <div className="border-t border-line p-3">{go}</div>
      </form>
      <Results>
        <div className="panel grid place-items-center p-8 text-center"><div><h2 className="font-display text-3xl font-extrabold sm:text-4xl">{about.name}</h2><p className="mt-3 text-dim">Uses {about.model}. What you make shows up here.</p></div></div>
      </Results>
    </div>
  );
}
