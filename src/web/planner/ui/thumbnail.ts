/**
 * Data for a small SVG picture of a layout (the artifact's `thumb()`): the room's floor rectangles, the slope
 * zone, solid fixtures, the pieces as turned rectangles and the doors in use. Pure, so it can be tested; the
 * React component only draws it.
 */
import type { FloorPlan, Placement, Rect } from "../../../shared/plan.ts";
import { flatCeilingStart, localToPlan, roomBounds, roomCeiling, roomRects } from "../geometry.ts";

export interface ThumbPiece {
  id: string;
  /** SVG polygon points "x,y x,y …" in plan metres. */
  points: string;
  fill: string;
  opacity: number;
  /** A bed's pillow end (darker strip), if any. */
  pillow?: string;
}

export interface LayoutThumb {
  viewBox: string;
  /** The floor finish's colour token, as on the floor overview. */
  floor: string;
  rects: Rect[];
  /** Floor parts under the slope (ceiling below the flat part). */
  slope: Rect[];
  /** Posts, counters and other solid fixed parts. */
  fixtures: Rect[];
  pieces: ThumbPiece[];
  /** Doors in use, as line segments [x1, y1, x2, y2]. */
  doors: [number, number, number, number][];
}

const f2 = (v: number) => +v.toFixed(2);
const pts = (a: [number, number][]) => a.map((p) => `${f2(p[0])},${f2(p[1])}`).join(" ");

/** Solid fixtures worth drawing at this size. */
const FIXTURES: readonly string[] = ["post", "counter", "radiator", "shelf", "chimney"];

export function layoutThumb(plan: FloorPlan, roomKey: string, placements: readonly Placement[], closedDoors: readonly string[]): LayoutThumb {
  const rects = roomRects(plan, roomKey);
  const b = roomBounds(plan, roomKey);
  const m = 0.15;
  const viewBox = `${f2(b[0] - m)} ${f2(b[1] - m)} ${f2(b[2] - b[0] + 2 * m)} ${f2(b[3] - b[1] + 2 * m)}`;

  const slope: Rect[] = [];
  const flat = flatCeilingStart(roomCeiling(plan, roomKey));
  if (flat) {
    for (const r of rects) {
      if (flat.north > r[1] + 0.01) slope.push([r[0], r[1], r[2], Math.min(r[3], flat.north)]);
      if (flat.south < r[3] - 0.01) slope.push([r[0], Math.max(r[1], flat.south), r[2], r[3]]);
    }
  }

  const inside = (r: Rect) => r[0] < b[2] && r[2] > b[0] && r[1] < b[3] && r[3] > b[1];
  const fixtures = plan.fixtures
    .filter((f) => (f.roomKey ? f.roomKey === roomKey : inside(f.rect)) && f.solid && FIXTURES.includes(f.kind))
    .map((f) => f.rect);

  const pieces = placements.map((p): ThumbPiece => {
    const corner = (a: number, c: number) => localToPlan(p, (a * p.w) / 2, (c * p.d) / 2);
    const fill = p.kind === "pipe" ? "#3a3a3a" : p.kind === "bed" ? "#ffffff" : p.color;
    const out: ThumbPiece = {
      id: p.id,
      points: pts([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]),
      fill,
      opacity: p.kind === "rug" ? 0.55 : 1,
    };
    if (p.kind === "bed") {
      const c = (a: number, v: number) => localToPlan(p, (a * p.w * 0.9) / 2, (v * p.d) / 2);
      out.pillow = pts([c(-1, -1), c(1, -1), c(1, -0.7), c(-1, -0.7)]);
    }
    return out;
  });

  const closed = new Set(closedDoors);
  const doors: LayoutThumb["doors"] = [];
  for (const w of plan.walls) {
    const [x0, y0, x1, y1] = w.rect;
    if (!(x0 <= b[2] + 0.3 && x1 >= b[0] - 0.3 && y0 <= b[3] + 0.3 && y1 >= b[1] - 0.3)) continue;
    const alongX = x1 - x0 >= y1 - y0;
    for (const o of w.openings) {
      if (o.kind !== "door" || closed.has(o.id)) continue;
      const mid = alongX ? (y0 + y1) / 2 : (x0 + x1) / 2;
      const c = (o.from + o.to) / 2;
      const off = (alongX ? y1 - y0 : x1 - x0) / 2 + 0.1;
      const sides: [number, number][] = alongX ? [[c, mid - off], [c, mid + off]] : [[mid - off, c], [mid + off, c]];
      if (!sides.some(([x, y]) => rects.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]))) continue;
      doors.push(alongX ? [o.from, mid, o.to, mid] : [mid, o.from, mid, o.to]);
    }
  }
  const floor = `var(--plan-${plan.rooms.find((r) => r.key === roomKey)?.finish ?? "parquet"})`;
  return { viewBox, floor, rects, slope, fixtures, pieces, doors };
}
