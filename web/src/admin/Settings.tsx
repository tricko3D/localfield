import { api, useAction } from "../api.ts";
import { Button, count, Field, Loading, Notice, Tag } from "../ui.tsx";
import { MODES, useAdmin, useStatus, type DayPlan, type Mode, type Status } from "./data.ts";

interface Param { type: string; required?: boolean; min?: number; max?: number; maxLength?: number; default?: unknown; enum?: unknown[]; description?: string }
interface Template { name: string; title: string; description: string; enabled: boolean; params: Record<string, Param> }

function allowed(p: Param): string {
  return [
    p.enum?.join(", "),
    p.min != null && p.max != null ? `${p.min} to ${p.max}` : p.min != null ? `${p.min} or more` : p.max != null ? `${p.max} or less` : "",
    p.maxLength ? `Up to ${p.maxLength} characters` : "",
    p.default != null && p.default !== "" ? `Default ${p.default}` : "",
  ].filter(Boolean).join(". ");
}

export function Templates() {
  const { data, error } = useAdmin<{ templates: Template[] }>("/templates");
  const toggle = useAction(async (t: Template) => { await api(`/admin/api/templates/${encodeURIComponent(t.name)}/enabled`, "POST", { enabled: !t.enabled }); return `${t.title} is ${t.enabled ? "off" : "on"}`; }, ["admin", "session"]);
  const reload = useAction(async () => { await api("/admin/api/templates/reload", "POST", {}); return "Templates reloaded"; }, ["admin", "session"]);
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1>Templates</h1><p className="mt-1 text-dim">Each tool in the studio runs one of these ComfyUI workflows.</p></div><Button onClick={() => reload.mutate()}>Reload from disk</Button></div>
      {error && <Notice title="Templates couldn't load">{error.message}</Notice>}
      {data?.templates.length === 0 && <Notice title="No templates"><p>Add workflow files to the workflows folder on the PC, then reload.</p></Notice>}
      <ul className="panel divide-y divide-line">
        {data?.templates.map((t) => (
          <li key={t.name} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-72"><div className="flex items-center gap-2"><h2 className="text-base">{t.title}</h2><Tag tone={t.enabled ? "good" : ""}>{t.enabled ? "On" : "Off"}</Tag></div><p className="text-sm text-dim">{t.description}</p></div>
              <Button disabled={toggle.isPending} onClick={() => toggle.mutate(t)}>{t.enabled ? "Turn off" : "Turn on"}</Button>
            </div>
            <details className="mt-2"><summary className="text-sm text-dim">{count(Object.keys(t.params).length, "setting")}</summary>
              <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm [&_td]:py-1.5 [&_td]:pr-4 [&_th]:py-1.5 [&_th]:pr-4"><thead><tr><th>Setting</th><th>Type</th><th>Allowed</th><th>What it does</th></tr></thead><tbody className="text-dim">{Object.entries(t.params).map(([name, p]) => <tr key={name}><td className="text-text">{name}{p.required ? " (required)" : ""}</td><td>{p.type}</td><td>{allowed(p)}</td><td>{p.description}</td></tr>)}</tbody></table></div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const Rules = () => (Object.keys(MODES) as Mode[]).map((m) => <option key={m} value={m}>{MODES[m].rule}</option>);

export function Schedule() {
  const { data } = useStatus();
  const save = useAction(async (form: FormData) => {
    const { config } = await api<Status>("/admin/api/status");
    const read = (day: string, field: string) => String(form.get(`${day}-${field}`));
    const schedule = Object.fromEntries(DAYS.map((day): [string, DayPlan] => {
      const [start, end, outside] = [read(day, "start"), read(day, "end"), read(day, "outside")];
      if (Boolean(start) !== Boolean(end)) throw new Error(`${capital(day)} needs both a start and an end time, or neither.`);
      const windows = start ? [{ start, end }, ...(config.schedule[day].windows ?? []).slice(1)] : [];
      return [day, { mode: read(day, "mode") as Mode, ...(windows.length ? { windows } : {}), ...(outside ? { outside: outside as Mode } : {}) }];
    }));
    await api("/admin/api/schedule", "PUT", { ...config, schedule });
    return "Schedule saved";
  }, ["admin"]);
  if (!data) return <Loading />;
  const { schedule, timezone } = data.config;
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(new FormData(e.currentTarget)); }}>
      <h1>Schedule</h1>
      <p className="mt-1 mb-6 text-dim">Times are in {timezone}. Leave both times empty to use the rule all day.</p>
      <div className="panel divide-y divide-line">
        {DAYS.map((day) => {
          const plan = schedule[day];
          const extra = (plan.windows?.length ?? 0) - 1;
          return (
            <fieldset key={day} className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-[7rem_1.4fr_8rem_8rem_1.4fr] lg:items-end">
              <legend className="contents"><span className="col-span-2 self-center font-display font-semibold lg:col-span-1 lg:pb-2.5">{capital(day)}</span></legend>
              <div className="col-span-2 lg:col-span-1"><Field label="Rule"><select name={`${day}-mode`} defaultValue={plan.mode} className="field"><Rules /></select></Field></div>
              <Field label="From"><input type="time" name={`${day}-start`} defaultValue={plan.windows?.[0]?.start} className="field" /></Field>
              <Field label="Until"><input type="time" name={`${day}-end`} defaultValue={plan.windows?.[0]?.end} className="field" /></Field>
              <div className="col-span-2 lg:col-span-1"><Field label="Outside those hours"><select name={`${day}-outside`} defaultValue={plan.outside ?? ""} className="field"><option value="">Automatic</option><Rules /></select></Field></div>
              {extra > 0 && <p className="col-span-full text-sm text-dim">{count(extra, "more time window")} set in config.json, kept as is.</p>}
            </fieldset>
          );
        })}
      </div>
      <Button type="submit" tone="main" className="mt-4" disabled={save.isPending}>Save schedule</Button>
    </form>
  );
}

const gigabytes = (bytes?: number) => (bytes ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : "Unknown");

export function Health() {
  const { data } = useStatus();
  if (!data) return <Loading />;
  const { comfy, concurrency } = data;
  const facts: Array<[string, string]> = [
    ["ComfyUI", comfy.ok ? "Running" : "Not answering"], ["Address on this PC", comfy.url], ["Running in ComfyUI", count(comfy.queueRunning, "job")],
    ["Waiting in ComfyUI", count(comfy.queuePending, "job")], ["Jobs at the same time", String(concurrency)], ...(comfy.error ? [["Error", comfy.error] as [string, string]] : []),
    ...comfy.devices.map((d): [string, string] => [d.name, `${gigabytes(d.vramFree)} free of ${gigabytes(d.vramTotal)}`]),
  ];
  return <div><h1 className="mb-6">Health</h1><dl className="panel divide-y divide-line text-sm">{facts.map(([k, v]) => <div key={k} className="grid gap-1 p-4 sm:grid-cols-[1fr_1.5fr]"><dt className="break-words text-dim">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl></div>;
}
