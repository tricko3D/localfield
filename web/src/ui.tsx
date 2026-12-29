import { Check, ChevronDown, CircleAlert, CircleCheck, Copy as CopyIcon, LoaderCircle, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "wouter";
import { tile } from "./tiles.ts";

type Tone = "main" | "plain" | "quiet" | "risk";
const TONES: Record<Tone, string> = {
  main: "bg-accent text-ink shadow-card hover:bg-accent-bright",
  plain: "bg-raised text-text border border-edge hover:border-dim",
  quiet: "text-dim hover:text-text hover:bg-raised",
  risk: "border border-line text-bad hover:border-bad",
};
export const button = (tone: Tone = "plain", extra = "") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 ${TONES[tone]} ${extra}`;

export function Button({ tone = "plain", className = "", type = "button", busy = false, disabled, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; /** Its own work is under way. */ busy?: boolean }) {
  return <button type={type} className={button(tone, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>{busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}{children}</button>;
}

export function Tag({ tone = "", children }: { tone?: "good" | "warn" | "bad" | ""; children: ReactNode }) {
  const color = { good: "text-good", warn: "text-warn", bad: "text-bad", "": "text-dim" }[tone];
  return <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-xs font-semibold whitespace-nowrap ${color}`}><span aria-hidden className="size-1.5 rounded-full bg-current" />{children}</span>;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="block font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-dim">{hint}</span>}
    </label>
  );
}

export function Choices<T extends string>({ label, value, options, names, onChange }: { label: string; value: T; options: readonly NoInfer<T>[]; names?: Record<string, string>; onChange(value: NoInfer<T>): void }) {
  return (
    <fieldset className="space-y-1.5 text-sm">
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}
            className="min-h-11 rounded-lg border border-edge px-3 text-dim transition active:scale-[0.97] hover:border-dim hover:text-text aria-pressed:border-accent aria-pressed:bg-accent-dim aria-pressed:text-text">
            {names?.[o] ?? o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export interface Option {
  key: string;
  label: string;
  options: readonly string[];
  names?: Record<string, string>;
  /** Shown for "nothing picked". Without it, one of the options is always picked. */
  none?: string;
}
const optionName = ({ names }: Option, value: string) => names?.[value] ?? value.charAt(0).toUpperCase() + value.slice(1);

/** One setting, drawn as a compact chip in the prompt bar or as a field in a side panel. */
export function Setting({ option, value, chip = false, onChange }: { option: Option; value: string; chip?: boolean; onChange(value: string): void }) {
  if (!chip && !option.none && option.options.length <= 6) {
    return <Choices label={option.label} value={value} options={option.options} names={Object.fromEntries(option.options.map((o) => [o, optionName(option, o)]))} onChange={onChange} />;
  }
  const select = (
    <select aria-label={option.label} value={value} onChange={(e) => onChange(e.target.value)}
      className={chip ? "min-h-11 cursor-pointer appearance-none rounded-lg border border-edge bg-raised py-2 pr-8 pl-3 text-sm font-medium transition-colors hover:border-dim" : "field"}>
      {option.none && <option value="">{chip ? `${option.label}: ${option.none}` : option.none}</option>}
      {option.options.map((o) => <option key={o} value={o}>{optionName(option, o)}</option>)}
    </select>
  );
  return chip ? <span className="relative shrink-0">{select}<ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-dim" /></span> : <Field label={option.label}>{select}</Field>;
}

export const Logo = ({ href = "/" }: { href?: string }) => <Link href={href} className="py-3 font-display text-lg font-extrabold tracking-tight">Local<span className="text-accent">Field</span></Link>;

/** The bar on top of every page. */
export function TopBar({ home, label, links, current, over = false, children }: { home?: string; /** Lies on top of a picture until the page scrolls. */ over?: boolean; label: string; links: ReadonlyArray<{ href: string; name: ReactNode }>; current?: string; children?: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  const [top, setTop] = useState(true);
  useEffect(() => {
    if (!over) return;
    const look = () => setTop(scrollY < 40);
    look();
    addEventListener("scroll", look, { passive: true });
    return () => removeEventListener("scroll", look);
  }, [over]);
  useEffect(() => {
    // On a phone the open page can be past the edge of the row.
    const on = row.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (on) row.current!.scrollLeft = on.offsetLeft - row.current!.offsetLeft - row.current!.clientWidth / 2 + on.clientWidth / 2;
  }, [current]);
  return (
    <header className={`sticky top-0 z-20 border-b transition-colors duration-300 ${over && top ? "border-transparent bg-linear-to-b from-ink via-ink/70 to-transparent bg-clip-padding" : "border-line bg-ink"}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-ink">Skip to content</a>
      <div className="stage flex flex-wrap items-center gap-x-6 lg:flex-nowrap">
        <Logo href={home} />
        <nav ref={row} aria-label={label} className="scroll-row order-last -mx-2 w-[calc(100%+1rem)] lg:order-none lg:w-auto lg:min-w-0">
          {links.map(({ href, name }) => (
            <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={`relative shrink-0 px-2.5 py-3 text-sm font-medium whitespace-nowrap ${over && top ? "text-text" : "text-dim"} transition-colors outline-offset-[-2px] after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-accent after:transition-transform hover:text-text aria-[current=page]:text-accent aria-[current=page]:after:scale-x-100`}>{name}</Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 text-sm text-dim">{children}</div>
      </div>
    </header>
  );
}

/** A picture that leads somewhere, with its name underneath. */
export function PictureCard({ href, picture, title, about, shape = "aspect-video" }: { href: string; picture: string; title: string; about?: string; shape?: string }) {
  return (
    <Link href={href} className="group flex h-full flex-col">
      <span className={`block overflow-hidden rounded-2xl bg-raised shadow-card ring-1 ring-line transition-shadow group-hover:ring-2 group-hover:ring-accent ${shape}`}>{tile(picture) && <img src={tile(picture)} alt="" loading="lazy" className="size-full object-cover object-[50%_25%] transition-transform duration-300 group-hover:scale-[1.03]" />}</span>
      <strong className="mt-3 font-display text-lg leading-tight font-extrabold transition-colors group-hover:text-accent">{title}</strong>
      {about && <span className="mt-0.5 text-sm text-dim">{about}</span>}
    </Link>
  );
}

/** A page that asks for one thing, such as signing in. */
export const OneThing = ({ children }: { children: ReactNode }) => (
  <main className="grid min-h-dvh place-items-center bg-[radial-gradient(60rem_30rem_at_50%_-8rem,var(--color-raised),transparent)] p-4"><div className="w-full max-w-md animate-arrive"><Logo /><div className="panel mt-1 p-6">{children}</div></div></main>
);

export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}
      className={`m-auto max-h-[92dvh] w-[calc(100vw-1.5rem)] overflow-auto rounded-2xl border border-line bg-panel text-text shadow-pop transition duration-200 backdrop:bg-ink/80 backdrop:backdrop-blur-sm starting:open:translate-y-2 starting:open:opacity-0 ${wide ? "max-w-6xl" : "max-w-md"}`}>
      <div className="p-4 sm:p-5">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2>{title}</h2>
          <Button tone="quiet" className="-my-2 -mr-2 px-3" onClick={() => ref.current?.close()}><X aria-hidden className="size-4" />Close</Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** A grey stand-in with the size of what is on its way, so nothing jumps when it arrives. */
export const Loading = ({ rows = 3, className = "h-20" }: { rows?: number; className?: string }) => (
  <div role="status" aria-label="Loading" className="w-full space-y-3">{Array.from({ length: rows }, (_, i) => <div key={i} className={`animate-shimmer rounded-2xl bg-panel ${className}`} />)}</div>
);

export function Notice({ title, icon: Icon, children }: { title: string; icon?: LucideIcon; children?: ReactNode }) {
  return (
    <div className="panel px-6 py-12 text-center">
      {Icon && <Icon aria-hidden className="mx-auto mb-4 size-8 text-accent" />}
      <h2>{title}</h2>
      {children && <div className="mx-auto mt-2 max-w-md text-dim">{children}</div>}
    </div>
  );
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // Browsers only offer the clipboard on https and localhost.
  const box = document.createElement("textarea");
  box.value = text;
  (document.querySelector("dialog[open]") ?? document.body).append(box);
  box.select();
  const copied = document.execCommand("copy");
  box.remove();
  if (!copied) throw new Error("Couldn't copy. Select the text and copy it by hand.");
}

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button onClick={() => copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, (err) => toast(err.message, true))}>
      {copied ? <Check aria-hidden className="size-4 text-good" /> : <CopyIcon aria-hidden className="size-4" />}<span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

let show: (message: string, bad?: boolean) => void = () => {};
export const toast = (message: string, bad = false) => show(message, bad);

export function Toasts() {
  const [current, setCurrent] = useState<{ message: string; bad: boolean; id: number } | null>(null);
  useEffect(() => { show = (message, bad = false) => setCurrent({ message, bad, id: Date.now() }); }, []);
  useEffect(() => {
    if (!current || current.bad) return; // a problem stays until it is closed
    const timer = setTimeout(() => setCurrent(null), 3500);
    return () => clearTimeout(timer);
  }, [current]);
  return (
    <div role={current?.bad ? "alert" : "status"} popover="manual" ref={(el) => { if (el) current ? (el.hidePopover(), el.showPopover()) : el.hidePopover(); }}
      className={`fixed inset-auto bottom-5 left-1/2 m-0 max-w-[min(92vw,32rem)] -translate-x-1/2 rounded-xl border bg-raised px-4 py-3 text-sm font-medium text-text shadow-pop transition duration-200 starting:open:translate-y-2 starting:open:opacity-0 ${current?.bad ? "border-bad" : "border-edge"}`}>
      {current && <div className="flex items-center gap-3">{current.bad ? <CircleAlert aria-hidden className="size-5 shrink-0 text-bad" /> : <CircleCheck aria-hidden className="size-5 shrink-0 text-good" />}<span className="min-w-0 wrap-anywhere">{current.message}</span>{current.bad && <Button tone="quiet" className="-my-2 -mr-2 px-3" onClick={() => setCurrent(null)}>Close</Button>}</div>}
    </div>
  );
}

export const when = (value: string | number) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
