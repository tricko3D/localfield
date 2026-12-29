import { useState } from "react";
import { api, isBusy, useAction } from "../api.ts";
import { jobName, kind, Media, STATUS } from "../media.tsx";
import { Link } from "wouter";
import { Button, button, Dialog, Loading, Notice, Tag, when } from "../ui.tsx";
import { useAdmin, type OwnerJob } from "./data.ts";

function JobRow({ job, move }: { job: OwnerJob; move?: { up?: () => void; down?: () => void } }) {
  const [confirming, setConfirming] = useState(false);
  const act = useAction(async (what: "approve" | "reject" | "cancel") => {
    await api(`/admin/api/jobs/${job.id}/${what}`, "POST", what === "reject" ? { reason: "Rejected by the owner" } : {});
    setConfirming(false);
    return { approve: "Job approved", reject: "Job rejected", cancel: "Job cancelled" }[what];
  }, ["admin"]);
  const name = job.user?.name ?? "Unknown user";
  const held = job.user?.disabled && ["pending", "approved"].includes(job.status);
  const [label, tone] = held ? (["Held", "bad"] as const) : job.status === "pending" ? (["Needs approval", "warn"] as const) : STATUS[job.status];
  const input = (n: string) => `/admin/api/jobs/${job.id}/inputs/${encodeURIComponent(n)}`;
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h3 className="line-clamp-2 break-words">{String(job.params?.prompt ?? job.params?.text ?? jobName(job))}</h3>
          <p className="text-sm text-dim">{name}, {jobName(job)}, {when(job.createdAt)}</p>
          {held && <p className="text-sm text-bad">{name} is blocked. This job stays here until you unblock them.</p>}
          {(job.status === "failed" ? job.error : job.rejectReason) && <p className="text-sm break-words text-bad">{job.status === "failed" ? job.error : job.rejectReason}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone={tone}>{label}</Tag>
          {move && <><Button tone="quiet" disabled={!move.up} onClick={move.up}>Move up</Button><Button tone="quiet" disabled={!move.down} onClick={move.down}>Move down</Button></>}
          {job.status === "pending" && <><Button disabled={act.isPending} onClick={() => act.mutate("reject")}>Reject</Button><Button tone="main" disabled={act.isPending} onClick={() => act.mutate("approve")}>Approve</Button></>}
          {["approved", "running"].includes(job.status) && <Button tone="risk" onClick={() => setConfirming(true)}>Cancel job</Button>}
        </div>
      </div>
      {job.status === "running" && <div><progress max={100} value={job.progress} aria-label="Progress" className="h-1.5 w-full accent-accent" /><p className="text-sm text-dim">{job.progressLabel}</p></div>}
      {(job.inputs.length > 0 || job.outputs.length > 0) && (
        <div className="flex flex-wrap gap-4">
          {job.inputs.length > 0 && <div><p className="mb-1 text-xs font-semibold text-dim">Input</p><div className="flex flex-wrap gap-2">{job.inputs.map((n) => <a key={n} href={input(n)} target="_blank" rel="noreferrer"><img src={`${input(n)}?size=small`} alt={`Input ${n}`} loading="lazy" className="size-28 rounded-lg object-cover" /></a>)}</div></div>}
          {job.outputs.length > 0 && (
            <div><p className="mb-1 text-xs font-semibold text-dim">Result</p><div className="flex flex-wrap gap-2">
              {job.outputs.map((o) => {
                const href = `/admin/api/jobs/${job.id}/outputs/${encodeURIComponent(o.filename)}`;
                const what = kind(o);
                if (what === "audio") return <div key={o.filename} className="w-72 rounded-lg bg-ink"><Media job={job} file={o} base="/admin/api" /></div>;
                return <a key={o.filename} href={href} target="_blank" rel="noreferrer" className="block size-28 overflow-hidden rounded-lg bg-ink" aria-label={`Open ${o.filename}`} download={what === "model" ? o.filename : undefined}>{what === "model" ? <span className="grid size-full place-items-center text-center text-sm">Download 3D</span> : <Media job={job} file={o} base="/admin/api" />}</a>;
              })}
            </div></div>
          )}
        </div>
      )}
      {confirming && <Dialog title="Cancel this job?" onClose={() => setConfirming(false)}><p className="mb-5 text-dim">It stops and can't be resumed. The person has to send it again.</p><Button tone="risk" disabled={act.isPending} onClick={() => act.mutate("cancel")}>Cancel job</Button></Dialog>}
    </li>
  );
}

/** What the studio made last, for everyone. */
function Latest() {
  const { data } = useAdmin<{ jobs: OwnerJob[] }>("/jobs");
  const made = (data?.jobs ?? []).flatMap((job) => job.outputs.filter((o) => ["image", "video"].includes(kind(o))).slice(0, 1).map((file) => ({ job, file }))).slice(0, 9);
  if (!made.length) return null;
  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-4"><h2 className="font-display text-2xl font-extrabold sm:text-3xl">Fresh from the studio</h2><Link href="/admin/history" className={button("quiet")}>All finished jobs</Link></div>
      <ul className="grid grid-flow-dense grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 xl:grid-cols-6">
        {made.map(({ job, file }, i) => (
          <li key={job.id} className={i === 0 ? "col-span-2 row-span-2" : ""}>
            <a href={`/admin/api/jobs/${job.id}/outputs/${encodeURIComponent(file.filename)}`} target="_blank" rel="noreferrer" className="group relative block aspect-square overflow-hidden rounded-xl bg-panel">
              <Media job={job} file={file} base="/admin/api" />
              <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-ink to-transparent p-3 pt-10 text-sm font-semibold">{job.user?.name ?? "Unknown user"}<span className="block font-normal">{when(job.createdAt)}</span></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const List = ({ children }: { children: React.ReactNode }) => <ul className="panel divide-y divide-line">{children}</ul>;

export function Queue() {
  const { data, error } = useAdmin<{ jobs: OwnerJob[] }>("/queue", 2000);
  const reorder = useAction(async (ids: string[]) => { await api("/admin/api/jobs/reorder", "POST", { ids }); }, ["admin"]);
  if (error) return <Notice title="The queue couldn't load">{error.message}</Notice>;
  if (!data) return <Loading />;
  const running = data.jobs.filter((j) => j.status === "running");
  const waiting = data.jobs.filter((j) => j.status !== "running");
  const swap = (a: number, b: number) => () => {
    const ids = waiting.map((j) => j.id);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    reorder.mutate([...running.map((j) => j.id), ...ids]);
  };
  return (
    <div className="space-y-12">
      <h1 className="sr-only">Queue</h1>
      {!data.jobs.length && <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6"><p className="text-lg">Nothing is waiting. New jobs from you and your friends show up here.</p><Link href="/create" className={button("main")}>Make something</Link></div>}
      {running.length > 0 && <section><h2 className="mb-3">Running now</h2><List>{running.map((j) => <JobRow key={j.id} job={j} />)}</List></section>}
      {waiting.length > 0 && <section><h2 className="mb-3">Up next</h2><List>{waiting.map((j, i) => <JobRow key={j.id} job={j} move={{ up: i ? swap(i, i - 1) : undefined, down: i < waiting.length - 1 ? swap(i, i + 1) : undefined }} />)}</List></section>}
      <Latest />
    </div>
  );
}

export function History() {
  const jobs = useAdmin<{ jobs: OwnerJob[] }>("/jobs");
  const logs = useAdmin<{ logs: Array<{ id: string; createdAt: string; userName: string; event: string; detail: string }> }>("/logs");
  const [shown, setShown] = useState(20);
  const done = jobs.data?.jobs.filter((j) => !isBusy(j)) ?? [];
  const problem = jobs.error ?? logs.error;
  if (problem) return <Notice title="History couldn't load">{problem.message}</Notice>;
  if (!jobs.data || !logs.data) return <Loading />;
  return (
    <div className="space-y-8">
      <h1 className="sr-only">History</h1>
      <section>
        <h2 className="mb-3">Finished jobs</h2>
        {done.length ? <List>{done.slice(0, shown).map((j) => <JobRow key={j.id} job={j} />)}</List> : <Notice title="No finished jobs"><p>Jobs move here once they end.</p></Notice>}
        {done.length > shown && <Button className="mt-3" onClick={() => setShown(shown + 40)}>Show more</Button>}
      </section>
      <section>
        <h2 className="mb-3">Activity log</h2>
        <div className="panel max-h-[32rem] overflow-auto"><table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-2 [&_th]:px-4 [&_th]:py-3">
          <thead className="sticky top-0 bg-panel"><tr><th>When</th><th>Who</th><th>What happened</th><th>Detail</th></tr></thead>
          <tbody className="divide-y divide-line">{logs.data.logs.map((l) => <tr key={l.id}><td className="whitespace-nowrap text-dim">{when(l.createdAt)}</td><td>{l.userName}</td><td>{l.event.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())}</td><td className="min-w-48 break-words text-dim">{l.detail}</td></tr>)}</tbody>
        </table></div>
      </section>
    </div>
  );
}
