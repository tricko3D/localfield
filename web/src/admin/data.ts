import { useQuery } from "@tanstack/react-query";
import { api, type Job } from "../api.ts";

export type Mode = "open" | "manual" | "hours" | "closed";
export const MODES: Record<Mode, { /** The picture behind it, from worlds.ts. */ scene: string; button: string; title: string; effect: string; rule: string }> = {
  open: { scene: "harbor-whale", button: "Open", title: "The gate is open", effect: "New jobs run straight away.", rule: "Run straight away" },
  manual: { scene: "drowned-bells", button: "Ask me", title: "The gate asks you first", effect: "New jobs wait until you approve them.", rule: "Ask me first" },
  hours: { scene: "lantern-walker", button: "Hours", title: "The gate follows set hours", effect: "Jobs run during the day's hours and are held outside them.", rule: "Run in these hours, hold the rest" },
  closed: { scene: "paper-town", button: "Closed", title: "The gate is closed", effect: "New jobs are refused.", rule: "Closed" },
};
export interface DayPlan { mode: Mode; windows?: Array<{ start: string; end: string }>; outside?: Mode }
export interface Status {
  gate: { effectiveMode: Mode; override: Mode | null; weekday: string; localTime: string };
  config: { timezone: string; schedule: Record<string, DayPlan>; limits: { defaultDailyQuota: number; defaultRateLimitPerHour: number } };
  comfy: { ok: boolean; url: string; queueRunning: number; queuePending: number; error?: string; devices: Array<{ name: string; vramFree?: number; vramTotal?: number }> };
  concurrency: number;
  cardTakenBy: string | null;
  waitingPeople: number;
  counts: { pending: number };
}
export interface User { id: string; name: string; login: string; owner: boolean; dailyQuota: number; rateLimitPerHour: number; disabled: boolean; askFirst: boolean; apps: Array<{ id: string; app: string; createdAt: number }> }
export interface QueueData { running: OwnerJob[]; line: OwnerJob[]; lineTotal: number; waiting: Array<{ user: User | null; count: number; newest: string }> }
export type OwnerJob = Job & { inputs: string[]; user: User | null };

/** Keys start with "admin", so one refresh after a change updates the whole dashboard. */
export const useAdmin = <T,>(path: string, every?: number, enabled = true) =>
  useQuery({ queryKey: ["admin", path], queryFn: () => api<T>(`/admin/api${path}`), refetchInterval: every, enabled });
export const useStatus = (enabled = true) => useAdmin<Status>("/status", 5000, enabled);
