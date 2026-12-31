import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "./ui.tsx";

export interface Session {
  state: "member" | "waiting" | "new" | "signed-out";
  /** The page was opened on the PC itself, where the owner signs in with a password. */
  onPc: boolean;
  needsPassword: boolean;
  owner: boolean;
  login: string;
  name: string;
  blocked: boolean;
  askFirst: boolean;
  gate: "open" | "manual" | "hours" | "closed";
  queue: number;
  tools: Record<string, boolean>;
  mcpUrl: string;
}
/** A visitor on the public pages, until the studio says who they are. It may be offline. */
export const GUEST: Session = { state: "signed-out", onPc: false, needsPassword: false, owner: false, login: "", name: "", blocked: false, askFirst: false, gate: "open", queue: 0, tools: {}, mcpUrl: `${location.origin}/mcp` };
export interface Output { filename: string; mime: string; bytes: number }
export interface Job {
  id: string;
  template: string;
  status: "pending" | "approved" | "running" | "completed" | "failed" | "rejected" | "cancelled";
  holdReason: "manual" | "hours" | "person" | null;
  promptPreview: string;
  progress: number;
  progressLabel: string;
  error: string | null;
  rejectReason: string | null;
  createdAt: string;
  outputs: Output[];
  params?: Record<string, unknown>;
}
export interface CastMember { id: string; name: string; look: string; images: number }

export class ApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(path, { method, ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body), headers: raw ? {} : { "content-type": "application/json" } }) }).catch(() => {
    throw new ApiError("OFFLINE", "LocalField isn't answering. Check your connection, or try again in a few minutes.");
  });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok || !reply.ok) throw new ApiError(reply.error?.code ?? "FAILED", reply.error?.message ?? `The request failed (${res.status}).`);
  return reply.data as T;
}

/** The sign-in service has its own reply format. */
export async function auth<T = any>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const reply = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(String(res.status), res.status === 429 ? "Too many tries. Wait a minute." : (reply.error?.message ?? reply.error_description ?? reply.message ?? "The sign-in failed. Try again."));
  return reply as T;
}
export const useSignOut = () => useAction(async () => { await auth("/sign-out"); location.assign("/"); });

const BUSY = ["pending", "approved", "running"];
export const isBusy = (job: Job) => BUSY.includes(job.status);
export const fileUrl = (job: Job, file: Output, base = "/api/app") => `${base}/jobs/${job.id}/outputs/${encodeURIComponent(file.filename)}`;

export const useSession = () => useQuery({ queryKey: ["session"], queryFn: () => api<Session>("/api/app/session"), refetchInterval: 15_000 });
export const useMember = () => useSession().data?.state === "member";
export const useJobs = () =>
  useQuery({
    queryKey: ["jobs"],
    enabled: useMember(),
    queryFn: async () => (await api<{ jobs: Job[] }>("/api/app/jobs?newest=1&params=1")).jobs,
    refetchInterval: (q) => (q.state.data?.some(isBusy) ? 1500 : 15_000),
  });
export interface CloudModel { id: string; name: string; kind: "image" | "video"; shapes: string[]; sizes: string[]; seconds: number[]; pictures: { min: number; max: number }; sound: boolean }
export const useCloudModels = (enabled: boolean) =>
  useQuery({ queryKey: ["cloud"], enabled, staleTime: 3_600_000, queryFn: async () => (await api<{ models: CloudModel[] }>("/api/app/cloud-models")).models });
export const useCast = () =>
  useQuery({ queryKey: ["cast"], enabled: useMember(), queryFn: async () => (await api<{ cast: CastMember[] }>("/api/app/cast")).cast });

/** Runs a change, says what happened, then refreshes the lists it touched. */
export function useAction<A = void>(work: (args: A) => Promise<string | void>, refresh: string[] = []) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: work,
    onSuccess: (message) => { if (message) toast(message); },
    onError: (err) => toast(err.message, true),
    onSettled: () => Promise.all(refresh.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  });
}

const MAX_PIXELS = 4_000_000;
const MAX_SIDE = 2048;

/** Phone photos are larger than the models accept, so they are made smaller here first. */
export async function uploadPicture(file: Blob, to = "/api/app/uploads"): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new ApiError("BAD_FILE", "This file can't be opened as a picture. Use a JPG, PNG or WebP.");
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height), Math.sqrt(MAX_PIXELS / (picture.width * picture.height)));
  let body = file;
  if (scale < 1 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(picture.width * scale);
    canvas.height = Math.floor(picture.height * scale);
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    body = await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("The picture couldn't be prepared."))), "image/webp", 0.95));
  }
  return (await api<{ image: string }>(to, "POST", body)).image;
}
