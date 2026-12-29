import { WEEKDAYS, type DaySchedule, type GateConfigFile, type Mode, type Weekday } from "./types.ts";

export interface ModeDecision {
  weekday: Weekday;
  localTime: string;
  scheduledMode: Mode;
  inWindow: boolean;
  effectiveMode: Mode;
  override: Mode | null;
  reason: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function zonedParts(date: Date, timeZone: string): { weekday: Weekday; hhmm: string; ymd: string } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = String(parts.weekday).toLowerCase() as Weekday;
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    weekday,
    hhmm: `${hour}:${parts.minute}`,
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function inWindows(hhmm: string, windows: { start: string; end: string }[] | undefined): boolean {
  if (!windows || windows.length === 0) return true;
  const now = minutesOf(hhmm);
  return windows.some((w) => {
    const start = minutesOf(w.start);
    const end = minutesOf(w.end);
    if (start === end) return true;
    if (start < end) return now >= start && now < end;
    return now >= start || now < end;
  });
}

export function evaluateMode(config: GateConfigFile, now = new Date()): ModeDecision {
  const { weekday, hhmm } = zonedParts(now, config.timezone);
  const day: DaySchedule = config.schedule[weekday];
  const windowed = Boolean(day.windows && day.windows.length > 0);
  const inside = inWindows(hhmm, day.windows);
  let scheduled: Mode;
  if (!windowed || inside) {
    scheduled = day.mode;
  } else if (day.outside) {
    scheduled = day.outside;
  } else if (day.mode === "hours") {
    scheduled = "hours";
  } else {
    scheduled = "closed";
  }

  const effective = config.override ?? scheduled;
  const reason = config.override
    ? `Manual override is ${config.override}`
    : windowed
      ? `${weekday} ${hhmm} ${config.timezone}: ${inside ? "inside" : "outside"} window, mode ${effective}`
      : `${weekday} ${hhmm} ${config.timezone}: mode ${effective}`;

  return {
    weekday,
    localTime: hhmm,
    scheduledMode: scheduled,
    inWindow: inside,
    effectiveMode: effective,
    override: config.override,
    reason,
  };
}

export function submissionDisposition(mode: Mode, inWindow: boolean, askFirst = false): {
  accept: boolean;
  status: "pending" | "approved" | "rejected";
  holdReason: "manual" | "hours" | "person" | null;
} {
  if (askFirst) {
    // The stricter of the gate and the person's own setting counts.
    const gate = submissionDisposition(mode, inWindow);
    return gate.status === "approved" ? { accept: true, status: "pending", holdReason: "person" } : gate;
  }
  if (mode === "closed") return { accept: false, status: "rejected", holdReason: null };
  if (mode === "open") return { accept: true, status: "approved", holdReason: null };
  if (mode === "manual") return { accept: true, status: "pending", holdReason: "manual" };
  // hours: auto-approve inside a window; otherwise hold until hours open
  if (inWindow) return { accept: true, status: "approved", holdReason: null };
  return { accept: true, status: "pending", holdReason: "hours" };
}

export function startOfLocalDayIso(now: Date, timeZone: string): string {
  const { ymd } = zonedParts(now, timeZone);
  // Interpret local midnight as an instant by binary-searching UTC. Good enough for quotas.
  const guess = new Date(`${ymd}T00:00:00Z`);
  for (let delta = -14; delta <= 14; delta++) {
    const candidate = new Date(guess.getTime() + delta * 3600_000);
    const parts = zonedParts(candidate, timeZone);
    if (parts.ymd === ymd && parts.hhmm === "00:00") return candidate.toISOString();
  }
  return `${ymd}T00:00:00.000Z`;
}

export function allWeekdays(): Weekday[] {
  return [...WEEKDAYS];
}

export function formatLocalClock(date: Date, timeZone: string): string {
  const { weekday, hhmm } = zonedParts(date, timeZone);
  return `${weekday} ${hhmm}`;
}

export { pad };
