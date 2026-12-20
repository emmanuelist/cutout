import { useEffect, useRef, type RefObject } from "react";
import { requestLog } from "../net/requestLog";
import { Flights, type SceneMode } from "./flights";
import { packets, type Frame, type Painter } from "./paint";

/** Runs the canvas: measures the labels, then draws the light and the packets around them. */
export function useScene(painter: Painter, mode: SceneMode, paused: boolean): RefObject<HTMLDivElement | null> {
  const root = useRef<HTMLDivElement>(null);
  const flights = useRef(new Flights());
  const lit = useRef(mode === "replay" || mode === "live" ? 1 : 0);

  useEffect(() => {
    flights.current.clear();
  }, [mode]);

  useEffect(() => {
    const box = root.current;
    const canvas = box?.querySelector("canvas");
    const g = canvas?.getContext("2d");
    const base = document.createElement("canvas");
    const baseG = base.getContext("2d");
    if (!box || !canvas || !g || !baseG) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const target = mode === "replay" || mode === "live" ? 1 : 0;
    const frame: Frame = { g, w: 0, h: 0, wide: false, mode, at: {}, lit: lit.current, flights: flights.current };
    let raf = 0;
    let last = 0;
    let visible = true;

    const drawBase = () => {
      baseG.clearRect(0, 0, frame.w, frame.h);
      painter.still({ ...frame, g: baseG });
    };
    const draw = () => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.drawImage(base, 0, 0);
      const scale = canvas.width / Math.max(1, frame.w);
      g.setTransform(scale, 0, 0, scale, 0, 0);
      painter.moving(frame);
      packets(frame, painter);
    };
    const measure = () => {
      const outer = canvas.getBoundingClientRect();
      const scale = Math.min(devicePixelRatio || 1, 2);
      frame.w = outer.width;
      frame.h = outer.height;
      frame.wide = innerWidth >= 960;
      for (const c of [canvas, base]) {
        c.width = Math.round(outer.width * scale);
        c.height = Math.round(outer.height * scale);
      }
      baseG.setTransform(scale, 0, 0, scale, 0, 0);
      frame.at = {};
      for (const element of box.querySelectorAll<HTMLElement>("[data-n]")) {
        const r = element.getBoundingClientRect();
        frame.at[element.dataset.n ?? ""] = { x: r.left - outer.left, y: r.top - outer.top, w: r.width, h: r.height };
      }
      drawBase();
      draw();
    };
    const still = () => reduced.matches || paused;
    // ?fps shows the measured frame rate, for checking real phones.
    const meter = new URLSearchParams(location.search).has("fps")
      ? box.parentElement?.querySelector<HTMLOutputElement>("[data-fps]")
      : null;
    let counted = 0;
    let since = performance.now();
    const count = (now: number) => {
      counted++;
      if (!meter || now - since < 2000) return;
      meter.hidden = false;
      meter.value = ` ${String(Math.round((counted * 1000) / (now - since)))} frames/s`;
      counted = 0;
      since = now;
    };
    const step = (now: number) => {
      count(now);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (Math.abs(target - frame.lit) > 0.004) {
        frame.lit += (target - frame.lit) * Math.min(1, dt * 5);
        drawBase();
      }
      lit.current = frame.lit;
      if (mode === "replay") frame.flights.replay(dt);
      frame.flights.step(dt);
      draw();
      raf = visible ? requestAnimationFrame(step) : 0;
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!still()) {
        last = performance.now();
        raf = requestAnimationFrame(step);
        return;
      }
      // A still frame: the light as it is now, with a few seconds of the replay already under way.
      frame.lit = lit.current = target;
      if (mode === "replay" && frame.flights.list.length === 0) {
        for (let i = 0; i < 70; i++) {
          frame.flights.replay(0.05);
          frame.flights.step(0.05);
        }
      }
      drawBase();
      draw();
    };

    const onLog = () => {
      if (mode === "replay") return;
      frame.flights.sync(requestLog.records);
      if (still()) draw();
    };
    onLog();
    const unsubscribe = requestLog.subscribe(onLog);
    const resized = new ResizeObserver(measure);
    resized.observe(box);
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible) run();
    });
    seen.observe(box);
    reduced.addEventListener("change", run);
    void document.fonts.ready.then(measure);
    measure();
    run();
    return () => {
      cancelAnimationFrame(raf);
      unsubscribe();
      resized.disconnect();
      seen.disconnect();
      reduced.removeEventListener("change", run);
    };
  }, [painter, mode, paused]);

  return root;
}
