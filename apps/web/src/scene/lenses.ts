import { AMBER, along, dot, glow, HAND, node, SERVICES, TIDE, WHITE, type Frame, type Painter, type Pt } from "./paint";

// Light stops at three glass lenses, the mix layers, and starts again past the exit.
const radius = (f: Frame) => (f.wide ? Math.min(f.h * 0.44, 178) : Math.min(f.w * 0.4, 170));

// Wide: sideways out of the source. Narrow: down, then in from the side, clear of the label.
function curve(f: Frame, a: Pt, b: Pt): [number, number, number, number, number, number] {
  const m = (a.x + b.x) / 2;
  return f.wide ? [m, a.y, m, b.y, b.x, b.y] : [a.x, b.y, a.x, b.y, b.x, b.y];
}
function beam(f: Frame, a: Pt, b: Pt, color: string, alpha: number) {
  const { g } = f;
  g.lineCap = "round";
  for (const [width, part] of [[14, 0.06], [6, 0.14], [1.75, 0.95]] as const) {
    g.strokeStyle = `rgba(${color},${String(part * alpha)})`;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.bezierCurveTo(...curve(f, a, b));
    g.stroke();
  }
}
function wedge(f: Frame, from: Pt, lens: Pt, color: string, alpha: number) {
  const { g, wide } = f;
  const R = radius(f);
  for (let n = 0; n < 9; n++) {
    const z = 1 - n * 0.1;
    const fill = g.createLinearGradient(from.x, from.y, lens.x, lens.y);
    fill.addColorStop(0, `rgba(${color},${String(0.085 * alpha)})`);
    fill.addColorStop(1, `rgba(${color},${String(0.025 * alpha)})`);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(from.x, from.y);
    if (wide) {
      g.lineTo(lens.x, lens.y - R * z);
      g.ellipse(lens.x, lens.y, R * 0.3 * z, R * z, 0, -Math.PI / 2, Math.PI / 2, from.x < lens.x);
    } else {
      const above = from.y < lens.y;
      g.lineTo(lens.x - R * z, lens.y);
      g.ellipse(lens.x, lens.y, R * z, R * 0.31 * z, 0, Math.PI, 0, above);
    }
    g.closePath();
    g.fill();
  }
}
function lens(f: Frame, p: Pt, i: number) {
  const { g, wide, lit } = f;
  const R = radius(f);
  const rx = wide ? R * 0.3 : R;
  const ry = wide ? R : R * 0.31;
  const left = i === 0 ? AMBER : HAND;
  const right = i === 2 ? TIDE : HAND;
  const oval = (x: number, y: number, a = 0, b = Math.PI * 2) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, a, b);
  };
  for (let s = 12; s >= 0; s--) {
    g.strokeStyle = `rgba(${s > 6 ? right : left},${String((0.05 + 0.1 * (1 - Math.abs(s / 6 - 1))) * (0.35 + 0.65 * lit))})`;
    g.lineWidth = 1.2;
    oval(p.x + (wide ? s - 6 : 0), p.y + (wide ? 0 : s - 6));
    g.stroke();
  }
  const fill = g.createLinearGradient(p.x - rx, p.y - ry, p.x + rx, p.y + ry);
  fill.addColorStop(0, `rgba(${left},${String(0.22 * lit)})`);
  fill.addColorStop(0.45, `rgba(${HAND},.05)`);
  fill.addColorStop(1, `rgba(${right},${String(0.22 * lit)})`);
  g.fillStyle = fill;
  oval(p.x, p.y);
  g.fill();
  const rims = wide
    ? ([[left, 2.2, 4.1], [right, -0.9, 0.9]] as const)
    : ([[left, 3.5, 5.9], [right, 0.4, 2.75]] as const);
  for (const [color, a, b] of rims) {
    for (const [width, alpha] of [[7, 0.12], [2, 0.9]] as const) {
      g.strokeStyle = `rgba(${color},${String(alpha * (0.3 + 0.7 * lit))})`;
      g.lineWidth = width;
      oval(p.x, p.y, a, b);
      g.stroke();
    }
  }
  g.strokeStyle = `rgba(${WHITE},.5)`;
  g.lineWidth = 1.4;
  g.beginPath();
  g.ellipse(p.x, p.y, rx * 0.82, ry * 0.86, 0, wide ? 3.5 : 3.7, wide ? 4.2 : 4.5);
  g.stroke();
}

// The word is wider than one lens, so the rims behind it are wiped out, softly.
function clearBehind({ g }: Frame, box: Pt & { w: number; h: number }) {
  g.save();
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = "rgba(0,0,0,.3)";
  for (let edge = 14; edge >= -4; edge -= 2) {
    g.beginPath();
    g.roundRect(box.x - edge, box.y - edge, box.w + edge * 2, box.h + edge * 2, 20);
    g.fill();
  }
  g.restore();
}

/** Seconds before the light on the glass changes its way of moving, and how long the change takes. */
const ACT_S = 5.5;
const CHANGE_S = 1.5;

type Act = (f: Frame, p: Pt, i: number, alpha: number) => void;
function arc(f: Frame, p: Pt, size: number, from: number, long: number, alpha: number) {
  const { g, wide } = f;
  const R = radius(f) * size;
  for (const [width, part] of [[10, 0.2], [2.5, 0.95]] as const) {
    g.strokeStyle = `rgba(${WHITE},${String(part * alpha)})`;
    g.lineWidth = width;
    g.beginPath();
    g.ellipse(p.x, p.y, wide ? R * 0.3 : R, wide ? R : R * 0.31, 0, from, from + long);
    g.stroke();
  }
}
// White, the colour of a sealed packet: this is the glass at work, not anyone's IP or withdrawal.
const ACTS: readonly Act[] = [
  // One glint runs round each lens, the next a little behind.
  (f, p, i, alpha) => {
    arc(f, p, 1, f.flights.time * 1.3 - i * 0.7, 1.3, alpha);
  },
  // Rings open from the middle of each lens in turn.
  (f, p, i, alpha) => {
    // On a phone the words fill the middle lens, so a ring there would only show as cut-off pieces.
    if (!f.wide && i === 1) return;
    for (const second of [0, 0.5]) {
      const u = (f.flights.time * 0.35 - i * 0.2 + second + 1) % 1;
      arc(f, p, 0.2 + 0.8 * u, 0, Math.PI * 2, alpha * Math.sin(Math.PI * u) * 0.75);
    }
  },
  // Two glints on each lens, and neighbours turn opposite ways.
  (f, p, i, alpha) => {
    const turn = f.flights.time * (i === 1 ? -0.8 : 0.8);
    for (const half of [0, Math.PI]) arc(f, p, 0.94, turn + half, 0.8, alpha);
  },
];
function glass(f: Frame) {
  if (f.lit < 0.02) return;
  const { g, w, h } = f;
  const at = f.flights.time / ACT_S;
  const act = Math.floor(at);
  const into = Math.min(1, ((at - act) * ACT_S) / CHANGE_S);
  const v = node(f, "verdict");
  g.save();
  // Never behind the words.
  g.beginPath();
  g.rect(0, 0, w, h);
  g.rect(v.x - 8, v.y - 8, v.w + 16, v.h + 16);
  g.clip("evenodd");
  g.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const p = node(f, `m${String(i + 1)}`);
    ACTS[act % ACTS.length]?.(f, p, i, f.lit * into);
    if (into < 1 && act > 0) ACTS[(act - 1) % ACTS.length]?.(f, p, i, f.lit * (1 - into));
  }
  g.restore();
}
// A brighter ray wanders inside the amber beam. It starts at the gateway and ends at the first lens.
function sweep(f: Frame) {
  if (f.lit < 0.02) return;
  const { g, wide } = f;
  const t = f.flights.time;
  const from = node(f, "gate");
  const to = node(f, "m1");
  const R = radius(f);
  const aim = (Math.sin(t * 0.5) + 0.5 * Math.sin(t * 0.83)) / 1.5;
  const fill = g.createLinearGradient(from.x, from.y, to.x, to.y);
  fill.addColorStop(0, `rgba(${AMBER},${String(0.2 * f.lit)})`);
  fill.addColorStop(1, `rgba(${AMBER},${String(0.05 * f.lit)})`);
  g.fillStyle = fill;
  for (const half of [0.2, 0.13, 0.06]) {
    g.beginPath();
    g.moveTo(from.x, from.y);
    for (const edge of [-half, half]) {
      // The ray's end sits on the lens's near rim, so it never spills past the glass.
      const a = aim * 0.75 + edge;
      const near = -0.3 * R * Math.sqrt(1 - a * a);
      if (wide) g.lineTo(to.x + near, to.y + a * R);
      else g.lineTo(to.x + a * R, to.y + near);
    }
    g.fill();
  }
}
// Opening the tunnel: your light goes out to the directory, then the gateway, and no further.
function reaching(f: Frame) {
  const a = node(f, "you");
  for (const [name, late] of [["dir", 0], ["gate", 0.5]] as const) {
    const b = node(f, name);
    const [x1, y1, x2, y2] = curve(f, a, b);
    const u = (f.flights.time * 0.7 + late) % 1;
    const q = 1 - u;
    const on = (p0: number, p1: number, p2: number, p3: number) =>
      q * q * q * p0 + 3 * q * q * u * p1 + 3 * q * u * u * p2 + u * u * u * p3;
    glow(f.g, { x: on(a.x, x1, x2, b.x), y: on(a.y, y1, y2, b.y) }, 34, AMBER, 1.6 * Math.sin(Math.PI * u));
  }
}

export const lenses: Painter = {
  still(f) {
    const { g, lit } = f;
    const at = (name: string) => node(f, name);
    // Opening the tunnel is what shows your IP to the directory and the gateway.
    const contacted = f.mode === "opening" ? 1 : lit;
    g.globalCompositeOperation = "lighter";
    glow(g, at("you"), f.wide ? 260 : 170, AMBER, 0.34);
    for (const [name, on] of [["host", 1], ["dir", contacted], ["gate", contacted]] as const) {
      const p = at(name);
      beam(f, at("you"), p, AMBER, 0.2 + 0.7 * on);
      glow(g, p, 44, AMBER, 0.15 + 0.6 * on);
      dot(g, p, 5.5, AMBER, 0.45 + 0.55 * on);
    }
    wedge(f, at("gate"), at("m1"), AMBER, lit);
    wedge(f, at("exit"), at("m3"), TIDE, lit);
    glow(g, at("exit"), f.wide ? 210 : 150, TIDE, 0.32 * lit);
    for (const name of ["rpc", "asp", "relayer"]) {
      beam(f, at("exit"), at(name), TIDE, 0.12 + 0.5 * lit);
      dot(g, at(name), 5.5, TIDE, 0.4 + 0.6 * lit);
    }
    const [relayer, chain] = [at("relayer"), at("chain")];
    beam(f, relayer, chain, TIDE, 0.2 + 0.6 * lit);
    dot(g, chain, 5.5, TIDE, 0.4 + 0.6 * lit);
    for (const i of [2, 1, 0]) lens(f, at(`m${String(i + 1)}`), i);
    if (f.wide) clearBehind(f, at("verdict"));
    g.globalCompositeOperation = "source-over";
    const you = at("you");
    for (const [color, turn] of [[AMBER, 0.5], [TIDE, -0.5]] as const) {
      g.fillStyle = `rgb(${color})`;
      g.beginPath();
      g.arc(you.x, you.y, 11, Math.PI * turn, Math.PI * (turn + 1));
      g.fill();
    }
  },
  moving(f) {
    if (f.mode === "opening") reaching(f);
    sweep(f);
    glass(f);
    for (const name of SERVICES) {
      const flash = f.flights.flash[name];
      if (flash < 0.02) continue;
      beam(f, node(f, "exit"), node(f, name), TIDE, flash);
      glow(f.g, node(f, name), 60, TIDE, flash);
      // An answer lands as one ring, kept small enough to stay off the label.
      f.g.strokeStyle = `rgba(${TIDE},${String(flash)})`;
      f.g.lineWidth = 2;
      f.g.beginPath();
      f.g.arc(node(f, name).x, node(f, name).y, 7 + 9 * (1 - flash), 0, Math.PI * 2);
      f.g.stroke();
    }
  },
  point(f, { s, off, service }) {
    const names = ["you", "gate", "m1", "m2", "m3", "exit", service];
    const p = along(names.map((name) => node(f, name)), s);
    const aside = off * radius(f) * 0.72;
    if (f.wide) p.y += aside;
    else p.x += aside;
    return { ...p, ink: s < 1 ? AMBER : s > 5 ? TIDE : WHITE };
  },
};
