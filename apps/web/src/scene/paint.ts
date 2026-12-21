import type { Flight, Flights, SceneMode, Service } from "./flights";

export type Pt = { x: number; y: number };
export type Frame = {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
  wide: boolean;
  mode: SceneMode;
  at: Record<string, Pt & { w: number; h: number }>;
  /** 0 with the tunnel closed or down, 1 with it open. */
  lit: number;
  flights: Flights;
};
export type Painter = {
  /** Drawn once, and again only when the size or `lit` changes. */
  still: (f: Frame) => void;
  moving: (f: Frame) => void;
  point: (f: Frame, flight: Flight) => Pt & { ink: string };
};

export const AMBER = "255,176,74";
export const TIDE = "94,232,224";
export const WHITE = "246,243,236";
export const HAND = "140,158,196";
export const DOUSED = "255,128,108";
export const SERVICES: readonly Service[] = ["rpc", "asp", "relayer"];

// One soft dot per colour, drawn once: building a gradient for every packet every frame is slow.
const sprites = new Map<string, HTMLCanvasElement>();
export function glow(g: CanvasRenderingContext2D, p: Pt, r: number, color: string, alpha: number) {
  let sprite = sprites.get(color);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = 128;
    const s = sprite.getContext("2d");
    if (!s) return;
    const fill = s.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, `rgba(${color},1)`);
    fill.addColorStop(0.35, `rgba(${color},.3)`);
    fill.addColorStop(1, `rgba(${color},0)`);
    s.fillStyle = fill;
    s.fillRect(0, 0, 128, 128);
    sprites.set(color, sprite);
  }
  g.globalAlpha = Math.max(0, Math.min(1, alpha));
  g.drawImage(sprite, p.x - r, p.y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}

export function dot(g: CanvasRenderingContext2D, p: Pt, r: number, color: string, alpha = 1) {
  g.fillStyle = `rgba(${color},${String(alpha)})`;
  g.beginPath();
  g.arc(p.x, p.y, r, 0, Math.PI * 2);
  g.fill();
}

export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const ease = (u: number) => u * u * (3 - 2 * u);
export function along(points: readonly Pt[], s: number): Pt {
  const i = Math.max(0, Math.min(points.length - 2, Math.floor(s)));
  const a = points[i];
  const b = points[i + 1];
  if (!a || !b) return { x: 0, y: 0 };
  const u = ease(Math.max(0, Math.min(1, s - i)));
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u) };
}
export const node = (f: Frame, name: string) => f.at[name] ?? { x: 0, y: 0, w: 0, h: 0 };

export function packets(f: Frame, painter: Painter) {
  for (const flight of f.flights.list) {
    const p = painter.point(f, flight);
    const bad = flight.ending === "failed" || flight.ending === "not-sent";
    const ink = bad ? DOUSED : p.ink;
    // A packet passing behind the verdict or a label dims, so the words stay easy to read.
    const behind = Object.entries(f.at).some(
      ([name, v]) => (name === "verdict" || name.startsWith("text-")) && p.x > v.x - 6 && p.x < v.x + v.w + 6 && p.y > v.y - 6 && p.y < v.y + v.h + 6,
    );
    const alpha = flight.fade * (behind ? 0.3 : 1);
    if (flight.ending === "failed") {
      // A failed request breaks apart where it was stopped.
      const out = 4 + 30 * (1 - flight.fade);
      for (let i = 0; i < 6; i++) {
        const turn = (i / 6) * Math.PI * 2 + flight.n;
        dot(f.g, { x: p.x + Math.cos(turn) * out, y: p.y + Math.sin(turn) * out }, 2, ink, alpha);
      }
      continue;
    }
    glow(f.g, p, 16, ink, 0.55 * alpha);
    dot(f.g, p, 3.5, ink, alpha);
  }
}
