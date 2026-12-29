import { lazy, Suspense, useState } from "react";
import { Link } from "wouter";
import { fileUrl, isBusy, useAction, api, type Job, type Output } from "./api.ts";
import { Box, Play } from "lucide-react";
import { Button, button, Dialog, Field, Tag, when } from "./ui.tsx";

const Model = lazy(() => import("./model.tsx"));
export const kind = (file: Output) => (file.filename.endsWith(".glb") ? "model" : file.mime.split("/")[0]);

const NAMES: Record<string, string> = {
  "studio-image": "Image", "studio-edit": "Edit", "studio-scene": "Image", "studio-video": "Video", "studio-cutout": "Cutout", "studio-upscale": "Enlarged",
  "text-to-speech": "Voice", "openrouter-image": "Image", "openrouter-video": "Video", "image-to-3d-draft": "3D draft", "image-to-3d-high": "3D model",
};
export const jobName = (job: Job) => NAMES[job.template] ?? job.template;
const words = (job: Job) => String(job.params?.prompt ?? job.params?.text ?? "");

export const STATUS: Record<Job["status"], [string, "good" | "warn" | "bad" | ""]> = {
  pending: ["Waiting for approval", "warn"], approved: ["In line", ""], running: ["Making", "warn"], completed: ["Done", "good"], failed: ["Failed", "bad"], rejected: ["Turned down", "bad"], cancelled: ["Cancelled", ""],
};

export function Media({ job, file, base, full = false }: { job: Job; file: Output; base?: string; full?: boolean }) {
  const src = fileUrl(job, file, base);
  const small = `${src}?size=small`;
  const what = kind(file);
  const fit = full ? "mx-auto max-h-[68dvh] w-auto max-w-full rounded-xl object-contain" : "size-full object-cover";
  if (what === "image") return <img src={full ? src : small} alt={words(job) || jobName(job)} loading="lazy" decoding="async" className={fit} />;
  if (what === "video") return <video src={src} aria-label={words(job)} className={fit} playsInline loop muted={!full} controls={full} autoPlay={full} preload="metadata" onMouseEnter={(e) => !full && e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => !full && e.currentTarget.pause()} />;
  if (what === "audio") {
    return (
      <div className="flex size-full flex-col justify-end gap-3 p-4">
        <p className={full ? "text-lg" : "line-clamp-2 text-sm"}>{words(job)}</p>
        <audio src={src} controls preload="metadata" className="w-full" aria-label="Speech" />
      </div>
    );
  }
  if (what === "model" && full) return <Suspense fallback={<p className="grid h-[60dvh] place-items-center text-dim">Opening the model</p>}><Model src={src} /></Suspense>;
  return <div className="grid size-full place-items-center p-4 text-center"><span><Box aria-hidden className="mx-auto size-10 text-accent" /><strong className="mt-3 block font-display">3D model</strong><span className="mt-1 block text-sm text-dim">Open to turn it around</span></span></div>;
}

function Pending({ job }: { job: Job }) {
  const cancel = useAction(async () => { await api(`/api/app/jobs/${job.id}/cancel`, "POST"); }, ["jobs"]);
  const [label, tone] = job.status === "pending" && job.holdReason === "hours" ? (["Waiting for opening hours", "warn"] as const) : STATUS[job.status];
  return (
    <div className="flex size-full flex-col justify-between gap-3 p-3 sm:p-4">
      <div className="space-y-2">
        <Tag tone={tone}>{label}</Tag>
        <p className="line-clamp-2 text-sm text-dim sm:line-clamp-3">{job.error ?? job.rejectReason ?? words(job)}</p>
      </div>
      {isBusy(job) && (
        <div className="space-y-2">
          {job.status === "running" && <progress max={100} value={job.progress} aria-label="Progress" className="h-1 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-raised [&::-webkit-progress-value]:bg-accent [&::-webkit-progress-value]:transition-[width]" />}
          <Button tone="quiet" className="-ml-2 px-2" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel</Button>
        </div>
      )}
    </div>
  );
}

export function Gallery({ jobs }: { jobs: Job[] }) {
  const [open, setOpen] = useState<{ id: string; file: string } | null>(null);
  const shown = jobs.filter((j) => j.status !== "cancelled");
  const job = shown.find((j) => j.id === open?.id);
  const file = job?.outputs.find((o) => o.filename === open?.file);
  return (
    <>
      <ul className="grid grid-flow-dense grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 xl:grid-cols-4">
        {shown.flatMap((j) =>
          (j.outputs.length ? j.outputs : [null]).map((o) => {
            const playable = o && kind(o) === "audio";
            return (
              <li key={`${j.id}/${o?.filename}`} className={`group relative animate-arrive overflow-hidden rounded-xl bg-panel shadow-card ring-1 ring-line ${!playable && o && shown.length > 4 && j === shown[0] && o === j.outputs[0] ? "col-span-2 row-span-2" : ""} ${playable ? "col-span-2 aspect-[2/1] md:col-span-1 md:aspect-square" : "aspect-square"}`}>
                {!o ? <Pending job={j} /> : (
                  <>
                    <Media job={j} file={o} />
                    {kind(o) === "video" && <span className="pointer-events-none absolute top-2 left-2 grid size-8 place-items-center rounded-full bg-ink/80"><Play aria-hidden className="size-4 fill-current" /></span>}
                    {!playable && words(j) && <p aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 line-clamp-2 bg-linear-to-t from-ink to-transparent p-3 pt-10 text-sm opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">{words(j)}</p>}
                    {playable
                      ? <Button tone="quiet" className="absolute right-2 top-2" onClick={() => setOpen({ id: j.id, file: o.filename })}>Details</Button>
                      : <button className="absolute inset-0 rounded-xl ring-accent outline-offset-[-3px] transition-shadow ring-inset hover:ring-2" aria-label={`Open: ${words(j) || jobName(j)}`} onClick={() => setOpen({ id: j.id, file: o.filename })} />}
                  </>
                )}
              </li>
            );
          }),
        )}
      </ul>
      {job && file && <Viewer job={job} file={file} onClose={() => setOpen(null)} />}
    </>
  );
}

function Viewer({ job, file, onClose }: { job: Job; file: Output; onClose(): void }) {
  const [naming, setNaming] = useState(false);
  const from = `job:${job.id}/${file.filename}`;
  const next = (path: string) => `${path}?from=${encodeURIComponent(from)}`;
  const prompt = words(job);
  const save = useAction(async (name: string) => {
    await api("/api/app/cast", "POST", { name, images: [from] });
    setNaming(false);
    return `${name} is saved in Characters`;
  }, ["cast"]);
  return (
    <Dialog title={jobName(job)} wide onClose={onClose}>
      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0"><Media job={job} file={file} full /></div>
        <div className="space-y-5 text-sm">
          {prompt && <div><h3 className="mb-1">Prompt</h3><p className="max-h-48 overflow-auto text-dim">{prompt}</p></div>}
          <p className="text-dim">{when(job.createdAt)}{job.params?.seed !== undefined && <>, seed {String(job.params.seed)}</>}</p>
          {job.params?.model !== undefined && <p className="text-dim">Made with {String(job.params.model)} on OpenRouter{typeof job.params.cost === "number" && <>, cost ${job.params.cost.toFixed(job.params.cost < 0.1 ? 3 : 2)}</>}</p>}
          <div className="flex flex-wrap gap-2">
            <a className={button("main")} href={fileUrl(job, file)} download={file.filename}>Download</a>
            {prompt && ["studio-image", "studio-video"].includes(job.template) && <Link className={button()} href={`/create/${job.template.slice(7)}?prompt=${encodeURIComponent(prompt)}`}>Reuse prompt</Link>}
          </div>
          {kind(file) === "image" && (
            <div>
              <h3 className="mb-2">Use this picture</h3>
              <div className="flex flex-wrap gap-2">
                <Link className={button()} href={next("/create/edit")}>Edit</Link>
                <Link className={button()} href={next("/create/video")}>Animate</Link>
                <Link className={button()} href={next("/create/3d")}>Make 3D</Link>
                <Link className={button()} href={next("/create/enlarge")}>Enlarge</Link>
                <Link className={button()} href={next("/create/cutout")}>Cut out</Link>
                <Link className={button()} href={next("/apps")}>Run an app</Link>
                <Button onClick={() => setNaming(true)}>Save as character</Button>
              </div>
            </div>
          )}
          {naming && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(String(new FormData(e.currentTarget).get("name"))); }}>
              <Field label="Character's name"><input name="name" required maxLength={60} autoFocus className="field" /></Field>
              <Button type="submit" tone="main" disabled={save.isPending}>Save character</Button>
            </form>
          )}
        </div>
      </div>
    </Dialog>
  );
}
