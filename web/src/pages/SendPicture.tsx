import { useState } from "react";
import { uploadPicture, useAction } from "../api.ts";
import { Button, Copy, OneThing } from "../ui.tsx";

/** For AI apps on a phone, which can't send files themselves. Opened from a link the app shows. */
export function SendPicture({ ticket }: { ticket: string }) {
  const [code, setCode] = useState("");
  const send = useAction(async (file: File) => setCode(await uploadPicture(file, `/files/${ticket}`)));
  if (code) {
    return (
      <OneThing>
        <h1 className="text-xl">Your picture is ready</h1>
        <p className="mt-2 mb-3 text-dim">Paste this code into the chat with your AI app.</p>
        <code className="code mb-4 break-all whitespace-normal">{code}</code>
        <div className="flex gap-2"><Copy text={code} label="Copy code" /><Button tone="quiet" onClick={() => setCode("")}>Send another</Button></div>
      </OneThing>
    );
  }
  return (
    <OneThing>
      <h1 className="text-xl">Send a picture to your AI app</h1>
      <p className="mt-2 mb-5 text-dim">Pick a photo and you get a short code for the chat.</p>
      <label className="flex min-h-12 items-center justify-center rounded-lg bg-accent px-4 font-semibold text-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
        {send.isPending ? "Sending" : "Choose a picture"}
        <input type="file" accept="image/*" className="sr-only" disabled={send.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) send.mutate(file); e.target.value = ""; }} />
      </label>
    </OneThing>
  );
}
