import { useState } from "react";
import { Link } from "wouter";
import { api, useAction, useCast, type CastMember } from "../api.ts";
import { Button, button, count, Dialog, Field, Notice } from "../ui.tsx";
import { Cover } from "../scene.tsx";
import { PictureSlot } from "./PictureSlot.tsx";

export function Characters() {
  const { data: cast, error } = useCast();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<CastMember | null>(null);
  const [pictures, setPictures] = useState<(string | undefined)[]>([]);
  const add = useAction(async (form: { name: string; look: string }) => {
    await api("/api/app/cast", "POST", { ...form, images: pictures.filter(Boolean) });
    setAdding(false);
    return `${form.name} is saved`;
  }, ["cast"]);
  const remove = useAction(async (m: CastMember) => {
    await api(`/api/app/cast/${m.id}`, "DELETE");
    setRemoving(null);
    return `${m.name} is removed`;
  }, ["cast"]);
  const open = () => { setPictures([]); setAdding(true); };
  return (
    <><Cover id="cloud-line">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="headline">Characters</h1><p className="mt-3 max-w-xl text-lg">Save someone once, then put them in any picture with the same face.</p></div>
        <Button tone="main" onClick={open}>Add character</Button>
      </div>
      </Cover>
    <div className="stage pt-4 pb-16">
      {error ? <Notice title="Characters couldn't load">{error.message}</Notice> : cast?.length === 0 ? <Notice title="No characters yet"><p>One clear, front-facing picture is enough. Two or three angles work better.</p></Notice> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {cast?.map((m) => (
            <li key={m.id} className="overflow-hidden rounded-2xl bg-panel">
              <img src={`/api/app/cast/${m.id}/0`} alt={m.name} loading="lazy" className="aspect-[4/5] w-full object-cover" />
              <div className="space-y-3 p-3">
                <div><h3>{m.name}</h3><p className="line-clamp-2 text-sm text-dim">{m.look || count(m.images, "picture")}</p></div>
                <div className="flex flex-wrap gap-2"><Link className={button("plain", "flex-1")} href={`/create/image?character=${m.id}`}>Use</Link><Button tone="quiet" onClick={() => setRemoving(m)}>Remove</Button></div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <Dialog title="Add character" onClose={() => setAdding(false)}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const form = new FormData(e.currentTarget); add.mutate({ name: String(form.get("name")), look: String(form.get("look")) }); }}>
            <Field label="Name"><input name="name" required maxLength={60} className="field" /></Field>
            <Field label="Look (optional)" hint="What must stay the same, such as a scar or a jacket."><input name="look" maxLength={400} className="field" /></Field>
            {[0, 1, 2].filter((i) => i === 0 || pictures[i - 1]).map((i) => <PictureSlot key={i} label={i ? `Picture ${i + 1} (optional)` : "Picture"} value={pictures[i]} onChange={(ref) => setPictures((old) => { const next = [...old]; next[i] = ref; return ref ? next : next.filter(Boolean); })} />)}
            <p className="text-sm text-dim">Only add people who agreed to it.</p>
            <Button type="submit" tone="main" className="w-full" disabled={!pictures.some(Boolean) || add.isPending}>Save character</Button>
          </form>
        </Dialog>
      )}
      {removing && (
        <Dialog title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="mb-5 text-dim">The saved pictures are deleted. Pictures you already made stay.</p>
          <Button tone="risk" disabled={remove.isPending} onClick={() => remove.mutate(removing)}>Remove character</Button>
        </Dialog>
      )}
    </div></>
  );
}
