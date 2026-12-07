import type { Rect } from "../../../shared/plan.ts";

export type Vec2 = [number, number];

/** Point in rectangle, edges included (1e-6 tolerance), as the artifact's inR(). */
export function inRectInclusive(r: Rect, x: number, y: number): boolean {
  return x >= r[0] - 1e-6 && x <= r[2] + 1e-6 && y >= r[1] - 1e-6 && y <= r[3] + 1e-6;
}

/** Point strictly inside a rectangle (edges excluded), as the artifact's obstacle tests. */
export function inRectStrict(r: Rect, x: number, y: number): boolean {
  return x > r[0] && x < r[2] && y > r[1] && y < r[3];
}

/** Rectangles overlap or touch, with `eps` slack. */
export function rectsTouch(a: Rect, b: Rect, eps = 0): boolean {
  return a[0] <= b[2] + eps && b[0] <= a[2] + eps && a[1] <= b[3] + eps && b[1] <= a[3] + eps;
}

/** Intersection of two rectangles, or null when they don't overlap with positive area. */
export function clipRect(a: Rect, b: Rect): Rect | null {
  const r: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
}

/** Bounding box of rectangles. */
export function boundsOf(rects: readonly Rect[]): Rect {
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}

/** Total length of the union of intervals. */
export function unionLength(intervals: readonly [number, number][]): number {
  const s = intervals.filter((i) => i[1] > i[0]).toSorted((a, b) => a[0] - b[0]);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [a, b] of s) {
    if (!cur || a > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [a, b];
    } else cur[1] = Math.max(cur[1], b);
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

/** Exact area of the union of axis-aligned rectangles (overlaps counted once). */
export function unionArea(rects: readonly Rect[]): number {
  const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]))].toSorted((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    const ys = rects.filter((r) => r[0] <= x0 && r[2] >= x1).map((r): [number, number] => [r[1], r[3]]);
    area += (x1 - x0) * unionLength(ys);
  }
  return area;
}
