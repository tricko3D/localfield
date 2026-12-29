import type { ComfyClient, ComfyHealth, ComfyHistoryImage, ComfyNode } from "./types.ts";

interface SystemStats {
  devices?: Array<{ name?: string; vram_total?: number; vram_free?: number }>;
}

interface QueueResponse {
  queue_running?: unknown[];
  queue_pending?: unknown[];
}

interface PromptHistory {
  status?: { status_str?: string; completed?: boolean; messages?: Array<[string, { exception_message?: string }]> };
}

function promptError(entry: PromptHistory): string {
  const failure = entry.status?.messages?.find(([type]) => type === "execution_error")?.[1];
  return `ComfyUI: ${failure?.exception_message?.trim() || "execution error"}`;
}

/** Every saved file of a prompt: images are listed under "images", 3D models under "3d". */
export function outputFiles(outputs: Record<string, unknown> | undefined): ComfyHistoryImage[] {
  return Object.values(outputs ?? {})
    .flatMap((node) => Object.values((node ?? {}) as Record<string, unknown>))
    .flatMap((list) => (Array.isArray(list) ? list : []))
    .filter((file): file is ComfyHistoryImage => typeof (file as ComfyHistoryImage | null)?.filename === "string");
}

export function createComfyClient(baseUrl: string): ComfyClient {
  const url = baseUrl.replace(/\/$/, "");

  async function getJson<T>(path: string): Promise<T> {
    const res = await fetch(`${url}${path}`);
    if (!res.ok) throw new Error(`ComfyUI ${path} failed: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  return {
    async health(): Promise<ComfyHealth> {
      try {
        const [stats, queue] = await Promise.all([
          getJson<SystemStats>("/system_stats"),
          getJson<QueueResponse>("/queue"),
        ]);
        return {
          ok: true,
          url,
          queueRunning: queue.queue_running?.length ?? 0,
          queuePending: queue.queue_pending?.length ?? 0,
          devices: (stats.devices ?? []).map((d) => ({
            name: d.name || "GPU",
            vramTotal: d.vram_total,
            vramFree: d.vram_free,
          })),
        };
      } catch (err) {
        return {
          ok: false,
          url,
          queueRunning: 0,
          queuePending: 0,
          devices: [],
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async uploadImage(bytes, filename, mime) {
      const form = new FormData();
      form.set("image", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
      form.set("type", "input");
      form.set("overwrite", "true");
      const res = await fetch(`${url}/upload/image`, { method: "POST", body: form });
      if (!res.ok) throw new Error(`ComfyUI upload failed: HTTP ${res.status}`);
      const body = (await res.json()) as { name: string; subfolder?: string };
      return body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
    },

    async submit(workflow: Record<string, ComfyNode>, clientId: string, promptId: string) {
      const res = await fetch(`${url}/prompt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: workflow, client_id: clientId, prompt_id: promptId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown; node_errors?: unknown };
      if (!res.ok) {
        throw new Error(`ComfyUI rejected the prompt: ${JSON.stringify(body.error ?? body)}`);
      }
    },

    async waitForPrompt(promptId, clientId, timeoutMs, onProgress, stopped) {
      const wsUrl = url.replace(/^http/, "ws") + `/ws?clientId=${encodeURIComponent(clientId)}`;
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error(`ComfyUI job timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        // A short job can finish before the socket is open, so the history decides too.
        const poll = setInterval(async () => {
          if (stopped?.()) return done();
          const entry = await getJson<Record<string, PromptHistory>>(`/history/${encodeURIComponent(promptId)}`).then(
            (history) => history[promptId],
            () => undefined,
          );
          if (entry?.status?.status_str === "error") done(new Error(promptError(entry)));
          else if (entry?.status?.completed) done();
        }, 1500);

        const done = (err?: Error) => {
          clearTimeout(timer);
          clearInterval(poll);
          try {
            ws.close();
          } catch {
            /* ignore */
          }
          if (err) reject(err);
          else resolve();
        };

        ws.addEventListener("error", () => done(new Error("ComfyUI websocket error")));
        ws.addEventListener("message", (event) => {
          if (typeof event.data !== "string") return;
          try {
            const msg = JSON.parse(event.data) as {
              type?: string;
              data?: { prompt_id?: string; node?: string | null; value?: number; max?: number; exception_message?: string };
            };
            if (msg.data?.prompt_id && msg.data.prompt_id !== promptId) return;
            if (msg.type === "progress" && msg.data?.max) {
              const pct = Math.round(((msg.data.value ?? 0) / msg.data.max) * 100);
              onProgress(pct, `Sampling ${msg.data.value}/${msg.data.max}`);
            }
            if (msg.type === "executing" && msg.data?.node) {
              onProgress(0, `Running node ${msg.data.node}`);
            }
            if (msg.type === "execution_error") {
              done(new Error(`ComfyUI: ${msg.data?.exception_message?.trim() || "execution error"}`));
            }
            if (msg.type === "executing" && msg.data?.node === null && msg.data.prompt_id === promptId) {
              done();
            }
          } catch {
            /* ignore malformed frames */
          }
        });
      });
    },

    async historyImages(promptId) {
      const history = await getJson<Record<string, { outputs?: Record<string, unknown> }>>(
        `/history/${encodeURIComponent(promptId)}`,
      );
      return outputFiles(history[promptId]?.outputs);
    },

    async view(image) {
      const params = new URLSearchParams({
        filename: image.filename,
        subfolder: image.subfolder ?? "",
        type: image.type ?? "output",
      });
      const res = await fetch(`${url}/view?${params}`);
      if (!res.ok) throw new Error(`ComfyUI view failed: HTTP ${res.status}`);
      const mime = image.filename.toLowerCase().endsWith(".glb")
        ? "model/gltf-binary"
        : res.headers.get("content-type") || "image/png";
      return { bytes: Buffer.from(await res.arrayBuffer()), mime };
    },

    async free() {
      await fetch(`${url}/free`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unload_models: true, free_memory: true }) }).catch(() => undefined);
    },

    async cancel(promptId) {
      const post = (path: string, body: unknown) =>
        fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
      const res = await post(`/api/jobs/${encodeURIComponent(promptId)}/cancel`, {});
      if (res?.ok) return;
      // Older versions have no such address. Out of the line first, in case it hasn't started.
      await post("/queue", { delete: [promptId] });
      await post("/interrupt", { prompt_id: promptId });
    },
  };
}

export function createMockComfy(options?: {
  fail?: boolean;
  images?: Array<{ filename: string; bytes: Buffer }>;
}): ComfyClient & { submitted: Record<string, ComfyNode>[] } {
  const submitted: Record<string, ComfyNode>[] = [];
  const images = options?.images ?? [{ filename: "mock.png", bytes: Buffer.from("89504e470d0a1a0a", "hex") }];
  return {
    submitted,
    async health() {
      return {
        ok: !options?.fail,
        url: "mock://comfy",
        queueRunning: 0,
        queuePending: 0,
        devices: [{ name: "Mock GPU", vramTotal: 8_000_000_000, vramFree: 6_000_000_000 }],
        error: options?.fail ? "mock down" : undefined,
      };
    },
    async uploadImage(_bytes, filename) {
      return filename;
    },
    async submit(workflow) {
      submitted.push(workflow);
    },
    async waitForPrompt(_promptId, _clientId, _timeoutMs, onProgress) {
      onProgress(100, "done");
    },
    async historyImages() {
      return images.map((img) => ({ filename: img.filename, subfolder: "", type: "output" }));
    },
    async view(image) {
      const found = images.find((img) => img.filename === image.filename) ?? images[0];
      return { bytes: found.bytes, mime: "image/png" };
    },
    async cancel() {},
    async free() {},
  };
}
