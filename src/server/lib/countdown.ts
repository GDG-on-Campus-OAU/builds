import { assembleGif, frame, imageData, type Rect, type Rgb } from "./gif";

/**
 * A countdown drawn as an animated GIF, for email: no JavaScript, no CSS, no web fonts. The server works out the
 * time left from an absolute deadline, so every reader sees the same moment whatever their timezone. Each image
 * holds one minute of seconds ticking, then stops on its last frame; opening the email again fetches a fresh one.
 *
 * Drawing is plain maths: every digit and letter is a few straight strokes with smooth (anti-aliased) edges,
 * rendered once per style and kept in memory. A request then only copies digits into place and compresses them.
 */

export type CountdownOptions = {
  /** Width in CSS pixels; the email shows it at this width. */
  width: number;
  /** Pixel density: 2 is sharp on most phones, 3 on the sharpest screens. */
  scale: 1 | 2 | 3;
  theme: "light" | "dark";
  labels: boolean;
  separators: boolean;
  /** What shows once the deadline passes: muted zeros, or the words "SUBMISSIONS CLOSED". */
  expired: "zeros" | "closed";
  colors: { bg?: Rgb; box?: Rgb; ink?: Rgb; accent?: Rgb };
};

export const COUNTDOWN_DEFAULTS: CountdownOptions = {
  width: 520,
  scale: 2,
  theme: "light",
  labels: true,
  separators: true,
  expired: "zeros",
  colors: {},
};

export const MIN_WIDTH = 240;
export const MAX_WIDTH = 640;
/** One minute of ticking: long enough to feel live, small enough for an email (about 40 KB at the default size). */
export const FRAMES = 60;

const hex = (v: string | undefined): Rgb | undefined => {
  if (!v || !/^[0-9a-f]{6}$/i.test(v)) return undefined;
  const n = Number.parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Options from a query string. Anything missing or out of range falls back to the default, and widths snap to
 * steps of 20, so a stranger can't make the server draw (and keep) endless variants.
 */
export function countdownOptions(q: (name: string) => string | undefined): CountdownOptions {
  const w = Number.parseInt(q("w") ?? "", 10);
  const width = Number.isFinite(w) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w / 20) * 20)) : COUNTDOWN_DEFAULTS.width;
  const s = q("scale") ?? q("s");
  const scale = s === "1" ? 1 : s === "3" ? 3 : 2;
  return {
    width,
    scale,
    theme: q("theme") === "dark" ? "dark" : "light",
    labels: q("labels") !== "0",
    separators: q("sep") !== "0",
    expired: q("expired") === "closed" ? "closed" : "zeros",
    colors: { bg: hex(q("bg")), box: hex(q("box")), ink: hex(q("ink")), accent: hex(q("accent")) },
  };
}

export type TimeLeft = { days: number; hours: number; minutes: number; seconds: number; total: number };

/** Whole seconds left, rounded up, so the clock reads 00:00:00:00 only when the deadline has truly passed. */
export function timeLeft(deadlineMs: number, nowMs: number): TimeLeft {
  const total = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor(total / 3600) % 24,
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60,
    total,
  };
}

/** The eight digits on the clock. Days past 99 show as 99. */
function digitsOf(t: TimeLeft): number[] {
  const days = Math.min(99, t.days);
  return [days, t.hours, t.minutes, t.seconds].flatMap((v) => [Math.floor(v / 10), v % 10]);
}

// --- Strokes. Digits sit on a 10 x 18 grid, letters on 8 x 12. Each glyph is a list of polylines.

type Glyph = number[][];

const DIGITS: Glyph[] = [
  [[3, 0, 7, 0, 10, 3, 10, 15, 7, 18, 3, 18, 0, 15, 0, 3, 3, 0]],
  [
    [2, 4, 6, 0, 6, 18],
    [2, 18, 10, 18],
  ],
  [[0, 3, 3, 0, 7, 0, 10, 3, 10, 7, 0, 18, 10, 18]],
  [[0, 0, 10, 0, 4, 7, 7, 7, 10, 10, 10, 15, 7, 18, 3, 18, 0, 15]],
  [[7, 18, 7, 0, 0, 12, 10, 12]],
  [[10, 0, 1, 0, 0, 8, 7, 8, 10, 11, 10, 15, 7, 18, 3, 18, 0, 15]],
  [[8, 0, 3, 0, 0, 3, 0, 15, 3, 18, 7, 18, 10, 15, 10, 11, 7, 8, 3, 8, 0, 11]],
  [[0, 0, 10, 0, 10, 3, 4, 18]],
  [
    [3, 0, 7, 0, 10, 3, 10, 5, 7, 8, 3, 8, 0, 5, 0, 3, 3, 0],
    [3, 8, 7, 8, 10, 11, 10, 15, 7, 18, 3, 18, 0, 15, 0, 11, 3, 8],
  ],
  [[2, 18, 7, 18, 10, 15, 10, 3, 7, 0, 3, 0, 0, 3, 0, 7, 3, 10, 7, 10, 10, 7]],
];

const LETTERS: Record<string, Glyph> = {
  A: [
    [0, 12, 0, 3, 3, 0, 5, 0, 8, 3, 8, 12],
    [0, 7, 8, 7],
  ],
  B: [
    [0, 6, 6, 6, 8, 4, 8, 2, 6, 0, 0, 0, 0, 12, 6, 12, 8, 10, 8, 8, 6, 6],
  ],
  C: [[8, 0, 2, 0, 0, 2, 0, 10, 2, 12, 8, 12]],
  D: [[0, 0, 5, 0, 8, 3, 8, 9, 5, 12, 0, 12, 0, 0]],
  E: [
    [8, 0, 0, 0, 0, 12, 8, 12],
    [0, 6, 6, 6],
  ],
  H: [
    [0, 0, 0, 12],
    [8, 0, 8, 12],
    [0, 6, 8, 6],
  ],
  I: [
    [4, 0, 4, 12],
    [1, 0, 7, 0],
    [1, 12, 7, 12],
  ],
  L: [[0, 0, 0, 12, 8, 12]],
  M: [[0, 12, 0, 0, 4, 6, 8, 0, 8, 12]],
  N: [[0, 12, 0, 0, 8, 12, 8, 0]],
  O: [[2, 0, 6, 0, 8, 2, 8, 10, 6, 12, 2, 12, 0, 10, 0, 2, 2, 0]],
  R: [
    [0, 12, 0, 0, 6, 0, 8, 2, 8, 4, 6, 6, 0, 6],
    [4, 6, 8, 12],
  ],
  S: [[8, 0, 2, 0, 0, 2, 0, 4, 2, 6, 6, 6, 8, 8, 8, 10, 6, 12, 0, 12]],
  T: [
    [0, 0, 8, 0],
    [4, 0, 4, 12],
  ],
  U: [[0, 0, 0, 10, 2, 12, 6, 12, 8, 10, 8, 0]],
  Y: [
    [0, 0, 4, 6, 8, 0],
    [4, 6, 4, 12],
  ],
};

const LABELS = ["DAYS", "HOURS", "MINUTES", "SECONDS"];
const CLOSED_TEXT = "SUBMISSIONS CLOSED";

// --- Colours. One palette per style: flat colours, then 16-step blends for smooth stroke edges.

const GDG: Rgb[] = [
  [66, 133, 244],
  [234, 67, 53],
  [251, 188, 4],
  [52, 168, 83],
];
const THEMES = {
  light: { bg: [255, 255, 255], box: [255, 255, 255], ink: [32, 33, 36], muted: [95, 99, 104] },
  dark: { bg: [32, 33, 36], box: [45, 46, 49], ink: [232, 234, 237], muted: [154, 160, 166] },
} satisfies Record<string, Record<string, Rgb>>;

// Index 0 is the page background.
const BOX = 1;
const INK = 2;
const ACCENT = 4;
const RAMP_INK_ON_BOX = 8;
const RAMP_MUTED_ON_BOX = 24;
const RAMP_INK_ON_BG = 40;
const LEVELS = 16;

function palette(o: CountdownOptions): Rgb[] {
  const t = THEMES[o.theme];
  const bg = o.colors.bg ?? t.bg;
  const box = o.colors.box ?? t.box;
  const ink = o.colors.ink ?? t.ink;
  const muted = t.muted;
  const accents = o.colors.accent ? [o.colors.accent, o.colors.accent, o.colors.accent, o.colors.accent] : GDG;
  const mix = (a: Rgb, b: Rgb, f: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * f)) as unknown as Rgb;
  const ramp = (from: Rgb, to: Rgb) => Array.from({ length: LEVELS }, (_, i) => mix(from, to, i / (LEVELS - 1)));
  return [bg, box, ink, muted, ...accents, ...ramp(box, ink), ...ramp(box, muted), ...ramp(bg, ink)];
}

// --- Drawing.

type Canvas = { w: number; h: number; px: Uint8Array };

function fill(c: Canvas, x: number, y: number, w: number, h: number, index: number) {
  for (let row = Math.max(0, y); row < Math.min(c.h, y + h); row++) {
    c.px.fill(index, row * c.w + Math.max(0, x), row * c.w + Math.min(c.w, x + w));
  }
}

/**
 * Draws round-ended strokes through the given points (in canvas pixels) onto a canvas whose pixels there are all
 * one flat colour, the ramp's first step. Each pixel gets the ramp step for how much of it the stroke covers.
 */
function stroke(c: Canvas, polylines: number[][], radius: number, ramp: number) {
  const cover = new Float32Array(c.w * c.h);
  for (const line of polylines) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const ax = line[i]!;
      const ay = line[i + 1]!;
      const bx = line[i + 2]!;
      const by = line[i + 3]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy || 1;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - radius - 1));
      const x1 = Math.min(c.w - 1, Math.ceil(Math.max(ax, bx) + radius + 1));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - radius - 1));
      const y1 = Math.min(c.h - 1, Math.ceil(Math.max(ay, by) + radius + 1));
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5 - ay;
        for (let x = x0; x <= x1; x++) {
          const pxx = x + 0.5 - ax;
          const t = Math.max(0, Math.min(1, (pxx * dx + py * dy) / len2));
          const ex = pxx - t * dx;
          const ey = py - t * dy;
          const k = Math.max(0, Math.min(1, radius + 0.5 - Math.sqrt(ex * ex + ey * ey)));
          const at = y * c.w + x;
          if (k > cover[at]!) cover[at] = k;
        }
      }
    }
  }
  for (let i = 0; i < cover.length; i++) {
    const level = Math.round(cover[i]! * (LEVELS - 1));
    if (level > 0) c.px[i] = ramp + level;
  }
}

/** Places a glyph's grid points at (x, y) with `unit` pixels per grid step. */
const place = (glyph: Glyph, x: number, y: number, unit: number) => glyph.map((line) => line.map((v, i) => (i % 2 === 0 ? x : y) + v * unit));

/** Strokes for a line of capital letters, starting at (x, y), with `size` the cap height in pixels. */
function textStrokes(text: string, x: number, y: number, size: number): number[][] {
  const unit = size / 12;
  const out: number[][] = [];
  let at = x;
  for (const ch of text) {
    const glyph = LETTERS[ch];
    if (glyph) out.push(...place(glyph, at, y, unit));
    at += 12 * unit;
  }
  return out;
}
const textWidth = (text: string, size: number) => ((text.length * 12 - 4) * size) / 12;

// --- Layout and the cached pieces for one style.

type Prepared = {
  w: number;
  h: number;
  palette: Rgb[];
  base: Uint8Array;
  closed: Uint8Array;
  cells: Rect[];
  tiles: Uint8Array[];
  mutedZero: Uint8Array;
  /** Compressed single-digit frames by digit, reused across requests. */
  singles: Map<number, Uint8Array>;
};

const cache = new Map<string, Prepared>();
const CACHE_LIMIT = 24;

function prepare(o: CountdownOptions): Prepared {
  const key = JSON.stringify(o);
  const hit = cache.get(key);
  if (hit) return hit;

  const S = o.scale;
  const W = o.width * S;
  const shadow = 3 * S;
  const border = 2 * S;
  const bar = 4 * S;
  const gap = Math.round(o.width * (o.separators ? 0.05 : 0.03)) * S;
  const bw = Math.floor((W - shadow - 3 * gap) / 4);
  const x0 = Math.floor((W - shadow - 3 * gap - 4 * bw) / 2);

  const dh = Math.round(bw * 0.4);
  const unit = dh / 18;
  const sw = Math.max(2, Math.round(dh * 0.12));
  const cw = Math.round(10 * unit) + sw + 2;
  const ch = dh + sw + 2;
  const dg = Math.round(dh * 0.16);
  const padTop = Math.round(bw * 0.12);
  const labelSize = Math.round(bw * 0.085);
  const labelGap = Math.round(bw * 0.08);
  const labelStroke = Math.max(1.4, labelSize * 0.15);
  const padBottom = o.labels ? Math.round(bw * 0.11) : padTop;
  const bh = border + bar + padTop + ch + (o.labels ? labelGap + labelSize + Math.ceil(labelStroke) : 0) + padBottom + border;
  const H = bh + shadow;

  const base: Canvas = { w: W, h: H, px: new Uint8Array(W * H) };
  const drawBox = (c: Canvas, x: number, w: number, accents: number[]) => {
    fill(c, x + shadow, shadow, w, bh, INK);
    fill(c, x, 0, w, bh, INK);
    fill(c, x + border, border, w - 2 * border, bh - 2 * border, BOX);
    const inner = w - 2 * border;
    accents.forEach((a, i) => {
      const from = Math.round((inner * i) / accents.length);
      const to = Math.round((inner * (i + 1)) / accents.length);
      fill(c, x + border + from, border, to - from, bar, ACCENT + a);
    });
  };

  const cells: Rect[] = [];
  const cellTop = border + bar + padTop;
  for (let b = 0; b < 4; b++) {
    const bx = x0 + b * (bw + gap);
    drawBox(base, bx, bw, [b]);
    const pairLeft = bx + Math.floor((bw - (2 * cw + dg)) / 2);
    cells.push({ left: pairLeft, top: cellTop, width: cw, height: ch }, { left: pairLeft + cw + dg, top: cellTop, width: cw, height: ch });
    if (o.labels) {
      const label = LABELS[b]!;
      const lx = bx + (bw - textWidth(label, labelSize)) / 2;
      stroke(base, textStrokes(label, lx, cellTop + ch + labelGap + labelStroke / 2, labelSize), labelStroke / 2, RAMP_MUTED_ON_BOX);
    }
    if (o.separators && b < 3) {
      const cx = bx + bw + (gap + shadow) / 2;
      const cy = cellTop + ch / 2;
      const off = dh * 0.22;
      stroke(base, [[cx, cy - off, cx, cy - off], [cx, cy + off, cx, cy + off]], sw * 0.55, RAMP_INK_ON_BG);
    }
  }

  const tile = (digit: number, ramp: number) => {
    const c: Canvas = { w: cw, h: ch, px: new Uint8Array(cw * ch).fill(BOX) };
    stroke(c, place(DIGITS[digit]!, 1 + sw / 2, 1 + sw / 2, unit), sw / 2, ramp);
    return c.px;
  };

  const closed: Canvas = { w: W, h: H, px: new Uint8Array(W * H) };
  const wide = 4 * bw + 3 * gap;
  drawBox(closed, x0, wide, [0, 1, 2, 3]);
  const size = Math.min(Math.round(dh * 0.42), Math.floor(((wide - 4 * border) * 12) / (CLOSED_TEXT.length * 12 - 4)));
  const closedStroke = Math.max(2, size * 0.14);
  stroke(
    closed,
    textStrokes(CLOSED_TEXT, x0 + (wide - textWidth(CLOSED_TEXT, size)) / 2, border + bar + (bh - border * 2 - bar - size) / 2, size),
    closedStroke / 2,
    RAMP_INK_ON_BOX,
  );

  const prepared: Prepared = {
    w: W,
    h: H,
    palette: palette(o),
    base: base.px,
    closed: closed.px,
    cells,
    tiles: DIGITS.map((_, d) => tile(d, RAMP_INK_ON_BOX)),
    mutedZero: tile(0, RAMP_MUTED_ON_BOX),
    singles: new Map(),
  };
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, prepared);
  return prepared;
}

function blit(dst: Uint8Array, dstW: number, src: Uint8Array, r: Rect) {
  for (let row = 0; row < r.height; row++) dst.set(src.subarray(row * r.width, (row + 1) * r.width), (r.top + row) * dstW + r.left);
}

function crop(src: Uint8Array, srcW: number, r: Rect): Uint8Array {
  const out = new Uint8Array(r.width * r.height);
  for (let row = 0; row < r.height; row++) out.set(src.subarray((r.top + row) * srcW + r.left, (r.top + row) * srcW + r.left + r.width), row * r.width);
  return out;
}

/**
 * The GIF for a deadline as seen at `nowMs`: the time left, then one frame per second for up to `frames` seconds.
 * Each later frame redraws only the digits that changed. Once the deadline passes it shows the expired state and stops.
 */
export function renderCountdown(deadlineMs: number, nowMs: number, o: CountdownOptions, frames = FRAMES): { gif: Uint8Array; width: number; height: number } {
  const p = prepare(o);
  const px = p.base.slice();
  const out: Uint8Array[] = [];
  const full: Rect = { left: 0, top: 0, width: p.w, height: p.h };
  let shown: number[] | null = null;

  for (let i = 0; i < frames; i++) {
    const left = timeLeft(deadlineMs, nowMs + i * 1000);
    const expired = left.total === 0;
    const digits = expired ? [] : digitsOf(left);

    if (expired && o.expired === "closed") {
      out.push(frame(full, 100, imageData(p.closed)));
      break;
    }
    if (expired) {
      p.cells.forEach((cell) => blit(px, p.w, p.mutedZero, cell));
      const first = p.cells[0]!;
      const last = p.cells[7]!;
      const span: Rect = { left: first.left, top: first.top, width: last.left + last.width - first.left, height: first.height };
      out.push(frame(i === 0 ? full : span, 100, imageData(i === 0 ? px : crop(px, p.w, span))));
      break;
    }

    const changed = shown ? digits.flatMap((d, j) => (d !== shown![j] ? [j] : [])) : digits.map((_, j) => j);
    changed.forEach((j) => blit(px, p.w, p.tiles[digits[j]!]!, p.cells[j]!));
    if (!shown) {
      out.push(frame(full, 100, imageData(px)));
    } else if (changed.length === 1) {
      const j = changed[0]!;
      const d = digits[j]!;
      let data = p.singles.get(d);
      if (!data) {
        data = imageData(p.tiles[d]!);
        p.singles.set(d, data);
      }
      out.push(frame(p.cells[j]!, 100, data));
    } else {
      const a = p.cells[changed[0]!]!;
      const b = p.cells[changed[changed.length - 1]!]!;
      const span: Rect = { left: a.left, top: a.top, width: b.left + b.width - a.left, height: a.height };
      out.push(frame(span, 100, imageData(crop(px, p.w, span))));
    }
    shown = digits;
  }

  return { gif: assembleGif(p.w, p.h, p.palette, out), width: Math.round(p.w / o.scale), height: Math.round(p.h / o.scale) };
}
