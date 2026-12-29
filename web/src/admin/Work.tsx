import { useState } from "react";
import { api, isBusy, useAction } from "../api.ts";
import { jobName, kind, Media, STATUS } from "../media.tsx";
import { Link } from "wouter";
import { Button, button, Dialog, Loading, Notice, Tag, when } from "../ui.tsx";
import { useAdmin, type OwnerJob, type QueueData, type User } from "./data.ts";

function JobRow({ job, move }: { job: OwnerJob; move?: { up?: () => void; down?: () => void } }) {
  const [confirming, setConfirming] = useState(false);
  const act = useAction(async (what: "approve" | "reject" | "cancel") => {
    await api(`/admin/api/jobs/${job.id}/${what}`, "POST", what === "reject" ? { reason: "Rejected by the owner" } : {});
    setConfirming(false);
    return { approve: "Job approved", reject: "Job rejected", cancel: "Job cancelled" }[what];
  }, ["admin"]);
  const name = job.user?.name ?? "Unknown user";
  const held = job.user?.disabled && ["pending", "approved"].includes(job.status);
  const [label, tone] = held ? (["Held", "bad"] as const) : job.status === "pending" ? ([job.holdReason === "hours" ? "Held until opening hours" : "Needs approval", "warn"] as const) : STATUS[job.status];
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

/** One person's jobs that wait for an answer, with one for all of them at once. */
function Waiting({ user, count, newest }: { user: User; count: number; newest: string }) {
  const [rows, setRows] = useState(3);
  const [asking, setAsking] = useState<{ approve: boolean; count: number; sentUntil: string } | null>(null);
  const jobs = useAdmin<{ jobs: OwnerJob[] }>(`/waiting/${user.id}?rows=${rows}`, 2000).data?.jobs;
  const answer = useAction(async ({ approve, sentUntil }: { approve: boolean; sentUntil: string }) => {
    const { answered } = await api<{ answered: number }>(`/admin/api/waiting/${user.id}`, "POST", { approve, sentUntil });
    setAsking(null);
    return `${answered} ${answered === 1 ? "job" : "jobs"} ${approve ? "approved" : "rejected"}`;
  }, ["admin"]);
  const ask = (approve: boolean) => () => setAsking({ approve, count, sentUntil: newest });
  return (
    <li>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <h3>{user.name} <span className="font-normal text-dim">{count} {count === 1 ? "job" : "jobs"} waiting</span></h3>
        {count > 1 && <div className="flex flex-wrap gap-2"><Button onClick={ask(false)}>Reject all</Button><Button onClick={ask(true)}>Approve all</Button></div>}
      </div>
      {jobs ? <ul className="divide-y divide-line border-t border-line">{jobs.map((j) => <JobRow key={j.id} job={j} />)}</ul> : <Loading />}
      {jobs && count > jobs.length && <Button tone="quiet" className="m-2" onClick={() => setRows(rows + 20)}>Show more of {user.name}'s jobs</Button>}
      {asking && (
        <Dialog title={`${asking.approve ? "Approve" : "Reject"} ${asking.count} jobs from ${user.name}?`} onClose={() => setAsking(null)}>
          <p className="mb-5 text-dim">{asking.approve ? "They go in line and run one after another." : "They won't run. The person has to send them again."} Jobs that arrive after you opened this stay waiting.</p>
          <Button tone={asking.approve ? "main" : "risk"} className="w-full" busy={answer.isPending} onClick={() => answer.mutate(asking)}>{asking.approve ? "Approve" : "Reject"} {asking.count} jobs</Button>
        </Dialog>
      )}
    </li>
  );
}

export function Queue() {
  const [rows, setRows] = useState(50);
  const { data, error } = useAdmin<QueueData>(`/queue?rows=${rows}`, 2000);
  const reorder = useAction(async (ids: string[]) => { await api("/admin/api/jobs/reorder", "POST", { ids }); }, ["admin"]);
  if (error) return <Notice title="The queue couldn't load">{error.message}</Notice>;
  if (!data) return <Loading />;
  const { running, line, lineTotal, waiting } = data;
  const swap = (a: number, b: number) => () => {
    const ids = line.map((j) => j.id);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    reorder.mutate([...running.map((j) => j.id), ...ids]);
  };
  return (
    <div className="space-y-12">
      <h1 className="sr-only">Queue</h1>
      {!running.length && !line.length && !waiting.length && <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6"><p className="text-lg">Nothing is waiting. New jobs from you and your friends show up here.</p><Link href="/create" className={button("main")}>Make something</Link></div>}
      {running.length > 0 && <section><h2 className="mb-3">Running now</h2><List>{running.map((j) => <JobRow key={j.id} job={j} />)}</List></section>}
      {waiting.length > 0 && <section><h2 className="mb-3">Waiting for approval</h2><List>{waiting.map((w) => w.user && <Waiting key={w.user.id} user={w.user} count={w.count} newest={w.newest} />)}</List></section>}
      {line.length > 0 && (
        <section>
          <h2 className="mb-3">Up next{lineTotal > line.length && <span className="font-normal text-dim"> {line.length} of {lineTotal}</span>}</h2>
          <List>{line.map((j, i) => <JobRow key={j.id} job={j} move={{ up: i ? swap(i, i - 1) : undefined, down: i < line.length - 1 ? swap(i, i + 1) : undefined }} />)}</List>
          {lineTotal > line.length && <Button className="mt-3" onClick={() => setRows(rows + 100)}>Show more</Button>}
        </section>
      )}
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
