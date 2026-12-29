import { useEffect, useRef, useState, type ReactNode } from "react";
import { clip, still } from "./worlds.ts";

/** People who asked their device for less movement, or less data, get the still picture. */
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);

/**
 * A moving picture. The still is there at once and the clip only loads when it has to play:
 * while it is on screen, or while the link or button around it is pointed at. A large scene that
 * has no clip drifts slowly instead.
 */
export function Scene({ id, play = "hover", className = "" }: { id: string; play?: "visible" | "hover" | "never"; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [moving, setMoving] = useState(false);
  const src = clip(id);
  useEffect(() => {
    if (play === "never" || !src || calm()) { setOn(false); return; }
    if (play === "visible") {
      const seen = new IntersectionObserver(([entry]) => setOn(entry.isIntersecting), { threshold: 0.25 });
      seen.observe(box.current!);
      return () => seen.disconnect();
    }
    const target = box.current!.closest("a, button") ?? box.current!;
    const start = () => setOn(true);
    const stop = () => setOn(false);
    target.addEventListener("pointerenter", start);
    target.addEventListener("pointerleave", stop);
    target.addEventListener("focus", start);
    target.addEventListener("blur", stop);
    return () => { target.removeEventListener("pointerenter", start); target.removeEventListener("pointerleave", stop); target.removeEventListener("focus", start); target.removeEventListener("blur", stop); };
  }, [play, src]);
  useEffect(() => {
    if (on) void video.current?.play().catch(() => {});
    else { video.current?.pause(); setMoving(false); }
  }, [on]);
  return (
    <span ref={box} className={`block overflow-hidden bg-panel ${className}`}>
      {still(id) && <img src={still(id)} alt="" loading={play === "visible" ? "eager" : "lazy"} className={`absolute inset-0 size-full object-cover ${play === "visible" && !src ? "motion-safe:animate-drift" : ""}`} />}
      {on && <video ref={video} src={src} muted loop playsInline autoPlay onPlaying={() => setMoving(true)} className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${moving ? "" : "opacity-0"}`} />}
    </span>
  );
}

/** The top of a page: a moving picture behind the bar, edge to edge, with the page's name on it. */
export function Cover({ id, height = "min-h-[26rem] sm:min-h-[56dvh]", play = true, children }: { id: string; height?: string; play?: boolean; children: ReactNode }) {
  return (
    <section className={`under-bar relative isolate flex animate-opening flex-col justify-end overflow-hidden ${height}`}>
      <div key={id} className="absolute inset-0 -z-10 animate-[arrive_900ms_ease-out_both]"><Scene id={id} play={play ? "visible" : "never"} className="absolute inset-0" /></div>
      <div className="absolute -inset-px -z-10 bg-linear-to-t from-ink via-ink/25 via-45% to-transparent" />
      <div className="stage pt-36 pb-8 sm:pb-10">{children}</div>
    </section>
  );
}
