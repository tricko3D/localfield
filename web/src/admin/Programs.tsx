import { api, useAction } from "../api.ts";
import { Button, button, Loading, Notice, Tag } from "../ui.tsx";
import { useAdmin } from "./data.ts";

type State = "off" | "starting" | "running" | "elsewhere" | "failed";
interface Program { id: string; name: string; about: string; gpu: boolean; state: State; open?: string; log: string }

const LABEL: Record<State, [string, "" | "good" | "warn" | "bad"]> = { off: ["Off", ""], starting: ["Starting", "warn"], running: ["Running", "good"], elsewhere: ["Running", "good"], failed: ["Stopped by itself", "bad"] };

/** Programs on the PC that aren't part of ComfyUI, plus ComfyUI itself. */
export function Programs() {
  const { data, error } = useAdmin<{ programs: Program[]; onPc: boolean }>("/programs", 2000);
  const act = useAction(async ({ id, name, what }: { id: string; name: string; what: "start" | "stop" }) => {
    await api(`/admin/api/programs/${id}/${what}`, "POST", {});
    return what === "start" ? `${name} is starting` : `${name} stopped`;
  }, ["admin"]);
  return (
    <div className="max-w-4xl">
      <h1>Launch</h1>
      <p className="mt-1 mb-6 text-dim">Start and stop models on the PC without opening a terminal. A model that needs the graphics card replaces the one before it, and studio jobs wait in line until you stop it.</p>
      {error && <Notice title="The list couldn't load">{error.message}</Notice>}
      {!data && !error && <Loading rows={2} />}
      <ul className="panel divide-y divide-line empty:hidden">
        {data?.programs.map((p) => {
          const [label, tone] = LABEL[p.state];
          const ours = p.state === "starting" || p.state === "running";
          return (
            <li key={p.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 basis-72"><div className="flex flex-wrap items-center gap-2"><h2 className="text-base wrap-anywhere">{p.name}</h2><Tag tone={tone}>{label}</Tag></div><p className="text-sm text-dim">{p.about}{p.state === "elsewhere" && ". Started outside LocalField, so close it on the PC"}</p></div>
                <div className="flex gap-2">
                  {p.open && data.onPc && <a href={p.open} target="_blank" rel="noreferrer" className={button()}>Open</a>}
                  {ours ? <Button tone="risk" busy={act.isPending && act.variables.id === p.id} disabled={act.isPending} onClick={() => act.mutate({ ...p, what: "stop" })}>Stop</Button>
                    : p.state !== "elsewhere" && <Button tone="main" busy={act.isPending && act.variables.id === p.id} disabled={act.isPending} onClick={() => act.mutate({ ...p, what: "start" })}>Start</Button>}
                </div>
              </div>
              {p.log && <details open={p.state === "failed"}><summary className="text-sm text-dim">What it says</summary><pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-ink p-3 text-xs whitespace-pre-wrap">{p.log}</pre></details>}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-dim">Language models (.gguf files) show up by themselves. To add another program or folder, edit <code>launchers.json</code> in the LocalField folder on the PC. That can't be done from the website, so nobody who gets into your account can run their own commands.</p>
    </div>
  );
}
