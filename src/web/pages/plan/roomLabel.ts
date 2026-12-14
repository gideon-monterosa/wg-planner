/**
 * Fits a room's label into the room on the floor overview: as big as it goes, wrapped to two lines if that helps,
 * clear of skylights, posts and walls, and near the middle of the room. Pure geometry in plan metres.
 */
import type { Rect } from "../../../shared/plan.ts";

export interface LabelRequest {
  name: string;
  /** Second line, longest first ("Gideon · 22.0 m²", "22.0 m²"); the first one that fits is used, or none. */
  details: readonly string[];
  /** The room's floor. */
  rects: readonly Rect[];
  /** Things the label must not cover. */
  obstacles: readonly Rect[];
  /** Things it only avoids when that costs nothing (door swings). */
  avoid?: readonly Rect[];
  /** Name sizes to try, biggest first. */
  sizes: readonly number[];
  detailSize: number;
}

export interface LabelFit {
  /** Centre of the label. */
  x: number;
  y: number;
  lines: string[];
  detail: string | null;
  size: number;
  /** Reads bottom to top (a narrow, tall room such as a balcony). */
  turned: boolean;
  /** The label's outer size as drawn on the plan (turned labels are tall). */
  w: number;
  h: number;
}

export const LINE = 1.15;

/** Estimated text width in em for the app's sans-serif font, semibold. */
export function textEm(s: string): number {
  let w = 0;
  for (const c of s) w += /[iljtfrI.,:;'’·|!() ]/.test(c) ? 0.36 : /[mwMW@]/.test(c) ? 0.9 : /[A-ZÄÖÜ0-9²]/.test(c) ? 0.67 : 0.58;
  return w;
}

/** The name on one line, then on two (split where the longer half is shortest). */
function wraps(name: string): string[][] {
  const words = name.split(/\s+/).filter(Boolean);
  const out = [[name]];
  let best: string[] | null = null;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    if (!best || Math.max(...two.map(textEm)) < Math.max(...best.map(textEm))) best = two;
  }
  if (best) out.push(best);
  return out;
}

const EPS = 1e-6;
const area = (r: Rect) => (r[2] - r[0]) * (r[3] - r[1]);
const overlaps = (a: Rect, b: Rect) => a[0] < b[2] - EPS && a[2] > b[0] + EPS && a[1] < b[3] - EPS && a[3] > b[1] + EPS;

/** Whether the rectangles together cover `box` (rooms are made of touching rectangles). */
function covered(box: Rect, rects: readonly Rect[]): boolean {
  const cuts = (i: 0 | 1) =>
    [box[i], box[i + 2]!, ...rects.flatMap((r) => [r[i], r[i + 2]!]).filter((v) => v > box[i] + EPS && v < box[i + 2]! - EPS)].sort((a, b) => a - b);
  const xs = cuts(0);
  const ys = cuts(1);
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < ys.length; j++) {
      if (xs[i]! - xs[i - 1]! < EPS || ys[j]! - ys[j - 1]! < EPS) continue;
      const x = (xs[i]! + xs[i - 1]!) / 2;
      const y = (ys[j]! + ys[j - 1]!) / 2;
      if (!rects.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3])) return false;
    }
  }
  return true;
}

/** The spot for a w × h box nearest to `target`: on it, or pushed against an edge of the room or of an obstacle. */
function place(w: number, h: number, target: readonly [number, number], rects: readonly Rect[], obstacles: readonly Rect[], avoid: readonly Rect[]): [number, number] | null {
  const spots = (i: 0 | 1, size: number) => [
    ...new Set([target[i], ...[...rects, ...obstacles, ...avoid].flatMap((r) => [r[i] - size / 2, r[i] + size / 2, r[i + 2]! - size / 2, r[i + 2]! + size / 2])]),
  ];
  let best: [number, number] | null = null;
  let cost = Infinity;
  const ys = spots(1, h);
  for (const x of spots(0, w)) {
    for (const y of ys) {
      const box: Rect = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      let c = Math.hypot(x - target[0], y - target[1]);
      if (c >= cost) continue;
      if (avoid.some((r) => overlaps(box, r))) c += 100;
      if (c >= cost || obstacles.some((r) => overlaps(box, r)) || !covered(box, rects)) continue;
      cost = c;
      best = [x, y];
    }
  }
  return best;
}

export function fitRoomLabel({ name, details, rects, obstacles, avoid = [], sizes, detailSize }: LabelRequest): LabelFit {
  const big = rects.reduce((a, c) => (area(c) > area(a) ? c : a));
  const target = [(big[0] + big[2]) / 2, (big[1] + big[3]) / 2] as const;
  const b: Rect = [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
  const inRoom = (list: readonly Rect[]) => list.filter((r) => overlaps(r, b));
  const hard = inRoom(obstacles);
  const soft = inRoom(avoid);

  const attempt = (turned: boolean, blocked: readonly Rect[]): LabelFit | null => {
    for (const size of sizes) {
      for (const detail of [...details, null]) {
        for (const lines of wraps(name)) {
          const long = Math.max(...lines.map((l) => textEm(l) * size), detail ? textEm(detail) * detailSize : 0) + size * 0.25;
          const high = lines.length * size * LINE + (detail ? detailSize * LINE : 0) + size * 0.2;
          const [w, h] = turned ? [high, long] : [long, high];
          const at = place(w, h, target, rects, blocked, soft);
          if (at) return { x: at[0], y: at[1], lines, detail, size, turned, w, h };
        }
      }
    }
    return null;
  };
  const fit = attempt(false, hard) ?? attempt(true, hard) ?? attempt(false, []) ?? attempt(true, []);
  if (fit) return fit;

  // Too long even for the smallest size: cut it to the room's longer side.
  const size = sizes[sizes.length - 1]!;
  const turned = big[3] - big[1] > big[2] - big[0];
  const room = Math.max(big[2] - big[0], big[3] - big[1]);
  let cut = name;
  while (cut.length > 1 && textEm(`${cut}…`) * size > room * 0.95) cut = cut.slice(0, -1).trimEnd();
  const long = textEm(`${cut}…`) * size;
  const high = size * LINE;
  return { x: target[0], y: target[1], lines: [`${cut}…`], detail: null, size, turned, w: turned ? high : long, h: turned ? long : high };
}
