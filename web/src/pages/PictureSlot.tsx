import { ImagePlus, X } from "lucide-react";
import { useState } from "react";
import { uploadPicture, useJobs } from "../api.ts";
import { kind } from "../media.tsx";
import { Button, Dialog, toast } from "../ui.tsx";

/** Where a picked picture is shown from. Uploads have a local preview, results come from the server. */
const previews = new Map<string, string>();
export const preview = (ref: string) => {
  const [, job, file] = /^job:([^/]+)\/(.+)$/.exec(ref) ?? [];
  return job ? `/api/app/jobs/${job}/outputs/${encodeURIComponent(file)}` : previews.get(ref);
};

/** A place for one picture. Small in the prompt bar, a drop area in a side panel. */
export function PictureSlot({ label, value, small = false, onChange }: { label: string; value?: string; small?: boolean; onChange(ref: string | undefined): void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const jobs = useJobs().data ?? [];
  const recent = jobs.flatMap((j) => j.outputs.filter((o) => kind(o) === "image").map((o) => `job:${j.id}/${o.filename}`)).slice(0, 24);
  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const ref = await uploadPicture(file);
      previews.set(ref, URL.createObjectURL(file));
      onChange(ref);
      setOpen(false);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const drop = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); },
  };
  const size = small ? "size-16 rounded-xl" : "aspect-video w-full rounded-xl";
  return (
    <div className={small ? "shrink-0" : "text-sm"}>
      {!small && <p className="mb-1.5 font-semibold">{label}</p>}
      {value ? (
        <div className={`group relative overflow-hidden bg-raised ${size}`}>
          <img src={preview(value)} alt={`Chosen: ${label}`} className={`size-full ${small ? "object-cover" : "object-contain"}`} />
          <button type="button" aria-label={`Remove: ${label}`} onClick={() => onChange(undefined)} className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-ink text-text hover:text-accent"><X aria-hidden className="size-4" /></button>
        </div>
      ) : (
        <button type="button" {...drop} aria-label={`Add: ${label}`} title={label} onClick={() => setOpen(true)} className={`grid place-items-center border border-dashed text-dim transition-colors hover:border-accent hover:text-text ${size} ${over ? "border-accent bg-accent-dim" : "border-edge bg-ink"}`}>
          <span className="grid justify-items-center gap-2"><ImagePlus aria-hidden className={small ? "size-5" : "size-7"} />{!small && <span>{busy ? "Uploading" : "Add or drop a picture"}</span>}</span>
        </button>
      )}
      {open && (
        <Dialog title={label} wide={recent.length > 0} onClose={() => setOpen(false)}>
          <label className="mb-5 flex min-h-12 items-center justify-center rounded-lg bg-accent px-4 font-semibold text-ink hover:bg-accent-bright has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            {busy ? "Uploading" : "Upload from this device"}
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {recent.length > 0 && <>
            <h3 className="mb-2">Or use something you made</h3>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {recent.map((ref) => <button key={ref} type="button" aria-label="Use this picture" onClick={() => { onChange(ref); setOpen(false); }} className="aspect-square overflow-hidden rounded-lg"><img src={preview(ref)} alt="" loading="lazy" className="size-full object-cover" /></button>)}
            </div>
          </>}
          {!recent.length && <Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button>}
        </Dialog>
      )}
    </div>
  );
}
