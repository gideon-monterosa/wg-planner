/**
 * Pure geometry for the floor-plan shape editor (Room → Edit shape): snapping, rectangle edits, walls touching a
 * room, opening placement along a wall, hit tests and defaults for new things. No React, no three.js.
 * Plan coordinates: metres, x east, y south (src/shared/plan.ts).
 */
import type { Fixture, FloorPlan, Opening, Rect, Wall } from "../../../shared/plan.ts";
import { FIXTURE_KINDS } from "../../../shared/plan.ts";
import { boundsOf, inRectInclusive, rectsTouch } from "../geometry/rect.ts";

/** Snap distance to neighbouring walls and room edges. */
export const SNAP_TOL = 0.05;
/** The smallest side of a rectangle the editor makes. */
export const MIN_SIDE = 0.02;
/** The smallest room rectangle side. */
export const MIN_ROOM_SIDE = 0.2;
/** The narrowest opening. */
export const MIN_OPENING = 0.2;

export type Edge = "w" | "n" | "e" | "s";
export type Axis = "x" | "y";

/** Millimetre rounding, so floats like 0.30000000000000004 don't reach the JSON. */
export const mm = (v: number): number => Math.round(v * 1000) / 1000;
/** Snap to whole centimetres. */
export const snapCm = (v: number): number => Math.round(v * 100) / 100;

/** The axis an edge moves along: w/e edges are x values, n/s edges y values. */
export const edgeAxis = (e: Edge): Axis => (e === "w" || e === "e" ? "x" : "y");
const EDGE_INDEX: Record<Edge, 0 | 1 | 2 | 3> = { w: 0, n: 1, e: 2, s: 3 };
export const edgeValue = (r: Rect, e: Edge): number => r[EDGE_INDEX[e]];

/**
 * Snaps `v` to the nearest candidate within `tol`, else to whole centimetres. Returns the value and the candidate
 * it snapped to (null when it only rounded).
 */
export function snapValue(v: number, candidates: readonly number[], tol = SNAP_TOL): { v: number; to: number | null } {
  let best: number | null = null;
  let bd = tol + 1e-9;
  for (const c of candidates) {
    const d = Math.abs(c - v);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best != null ? { v: mm(best), to: best } : { v: snapCm(v), to: null };
}

/** Moves one edge of a rectangle to `v`, keeping at least `min` between opposite edges. */
export function setEdge(r: Rect, e: Edge, v: number, min = MIN_SIDE): Rect {
  const n: Rect = [...r];
  if (e === "w") n[0] = mm(Math.min(v, r[2] - min));
  if (e === "e") n[2] = mm(Math.max(v, r[0] + min));
  if (e === "n") n[1] = mm(Math.min(v, r[3] - min));
  if (e === "s") n[3] = mm(Math.max(v, r[1] + min));
  return n;
}

export function moveRect(r: Rect, dx: number, dy: number): Rect {
  return [mm(r[0] + dx), mm(r[1] + dy), mm(r[2] + dx), mm(r[3] + dy)];
}

/**
 * The offset `d` to move the interval [a0, a1] by so that one of its ends lands on a candidate (within `tol`),
 * else `d` rounded to whole centimetres.
 */
export function snapShift(a0: number, a1: number, d: number, candidates: readonly number[], tol = SNAP_TOL): number {
  // Not moved along this axis (a straight drag along the other one): stay put, don't jump to a nearby wall.
  if (Math.abs(d) < 0.005) return 0;
  let best: number | null = null;
  let bd = tol + 1e-9;
  for (const end of [a0, a1]) {
    for (const c of candidates) {
      const dd = Math.abs(end + d - c);
      if (dd < bd) {
        bd = dd;
        best = c - end;
      }
    }
  }
  return best ?? snapCm(d); // keep the thing's own offset from the grid (a post at 12.615 stays at .5 cm)
}

/** Moves a rectangle by (dx, dy), snapping its edges to the candidates. */
export function snapMoveRect(r: Rect, dx: number, dy: number, cand: { x: readonly number[]; y: readonly number[] }, tol = SNAP_TOL): Rect {
  return moveRect(r, snapShift(r[0], r[2], dx, cand.x, tol), snapShift(r[1], r[3], dy, cand.y, tol));
}

/** `x, y, width, depth` in centimetres relative to `origin` (the room's north-west corner). */
export interface RelRect {
  x: number;
  y: number;
  w: number;
  d: number;
}
export function toRel(r: Rect, origin: readonly [number, number]): RelRect {
  const c = (v: number) => Math.round(v * 1000) / 10;
  return { x: c(r[0] - origin[0]), y: c(r[1] - origin[1]), w: c(r[2] - r[0]), d: c(r[3] - r[1]) };
}
export function fromRel(v: RelRect, origin: readonly [number, number]): Rect | null {
  if (![v.x, v.y, v.w, v.d].every(Number.isFinite) || v.w <= 0 || v.d <= 0) return null;
  const x0 = mm(origin[0] + v.x / 100);
  const y0 = mm(origin[1] + v.y / 100);
  return [x0, y0, mm(x0 + v.w / 100), mm(y0 + v.d / 100)];
}

/* ---- rooms ---- */

export function room(plan: FloorPlan, key: string) {
  const r = plan.rooms.find((x) => x.key === key);
  if (!r) throw new Error(`Unknown room "${key}"`);
  return r;
}

/** Replaces one room's fields (immutably). */
export function updateRoom(plan: FloorPlan, key: string, patch: Partial<FloorPlan["rooms"][number]>): FloorPlan {
  return { ...plan, rooms: plan.rooms.map((r) => (r.key === key ? { ...r, ...patch } : r)) };
}

/** A new niche rectangle: 1.0 × 0.6 m against the middle of the room's south edge. */
export function nicheRect(rects: readonly Rect[]): Rect {
  const b = boundsOf(rects);
  const cx = snapCm((b[0] + b[2]) / 2);
  return [mm(cx - 0.5), b[3], mm(cx + 0.5), mm(b[3] + 0.6)];
}

/** Removes rectangle `i`; a room keeps at least one. */
export function removeRect(rects: readonly Rect[], i: number): Rect[] {
  if (rects.length <= 1) return [...rects];
  return rects.filter((_, j) => j !== i);
}

/** Point on the room's floor (any of its rectangles, edges included). */
export const onRoom = (rects: readonly Rect[], x: number, y: number): boolean => rects.some((r) => inRectInclusive(r, x, y));

/* ---- walls and openings ---- */

/** A wall runs along x when its rect is at least as wide as deep (the long side is its direction). */
export const alongX = (r: Rect): boolean => r[2] - r[0] >= r[3] - r[1];
/** The wall's extent along its own axis. */
export const wallSpan = (w: Wall): [number, number] => (alongX(w.rect) ? [w.rect[0], w.rect[2]] : [w.rect[1], w.rect[3]]);

/** Walls within `tol` (default 0.3 m) of one of the room's rectangles. */
export function roomWalls(plan: FloorPlan, key: string, tol = 0.3): Wall[] {
  const rects = room(plan, key).rects;
  return plan.walls.filter((w) => rects.some((r) => rectsTouch(r, w.rect, tol)));
}

/** Fixtures of the room: `roomKey === key`, or unassigned ones whose footprint lies on the room's floor. */
export function roomFixtures(plan: FloorPlan, key: string): Fixture[] {
  const rects = room(plan, key).rects;
  return plan.fixtures.filter((f) => {
    if (f.roomKey) return f.roomKey === key;
    const [x0, y0, x1, y1] = f.rect;
    return [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].every(([x, y]) => onRoom(rects, x!, y!));
  });
}

/**
 * Places an opening of `width` starting at `from` inside the wall's span (it slides back in when it would stick
 * out, and shrinks when the wall is shorter than it). Centimetre precision.
 */
export function clampOpening(span: readonly [number, number], from: number, width: number): { from: number; to: number } {
  const len = span[1] - span[0];
  const w = Math.max(Math.min(width, len), Math.min(MIN_OPENING, len));
  let f = snapCm(from);
  if (f < span[0]) f = span[0];
  if (f + w > span[1]) f = span[1] - w;
  return { from: mm(f), to: mm(f + w) };
}

/** Moves an opening so it starts at `from`, keeping its width, inside the wall. */
export function moveOpening(wall: Wall, id: string, from: number): Wall {
  const span = wallSpan(wall);
  return {
    ...wall,
    openings: wall.openings.map((o) => (o.id === id ? { ...o, ...clampOpening(span, from, o.to - o.from) } : o)),
  };
}

/** Sets an opening's width, keeping its start (or sliding back inside the wall). */
export function setOpeningWidth(wall: Wall, id: string, width: number): Wall {
  const span = wallSpan(wall);
  return {
    ...wall,
    openings: wall.openings.map((o) => (o.id === id ? { ...o, ...clampOpening(span, o.from, Math.max(MIN_OPENING, width)) } : o)),
  };
}

/** Replaces one opening's fields. */
export function updateOpening(wall: Wall, id: string, patch: Partial<Opening>): Wall {
  return { ...wall, openings: wall.openings.map((o) => (o.id === id ? ({ ...o, ...patch } as Opening) : o)) };
}

/**
 * A wall gets a new rect: openings move along when the wall moves along its axis and are clamped back inside when
 * it gets shorter. A wall with openings can't turn (wider ↔ deeper): returns null then.
 */
export function setWallRect(wall: Wall, rect: Rect): Wall | null {
  if (alongX(rect) !== alongX(wall.rect) && wall.openings.length) return null;
  const old = wallSpan(wall);
  const next: Wall = { ...wall, rect };
  const span = wallSpan(next);
  const oldLen = old[1] - old[0];
  const newLen = span[1] - span[0];
  // A pure move (same length) shifts openings with the wall; a resize keeps them where they are.
  const shift = Math.abs(oldLen - newLen) < 1e-6 ? span[0] - old[0] : 0;
  next.openings = wall.openings.map((o) => ({ ...o, ...clampOpening(span, o.from + shift, o.to - o.from) }));
  return next;
}

export function updateWall(plan: FloorPlan, wall: Wall): FloorPlan {
  return { ...plan, walls: plan.walls.map((w) => (w.id === wall.id ? wall : w)) };
}

/** Problems with openings that the schema doesn't see: outside their wall, or overlapping each other. */
export function openingProblems(wall: Wall): string[] {
  const out: string[] = [];
  const [s0, s1] = wallSpan(wall);
  const sorted = wall.openings.toSorted((a, b) => a.from - b.from);
  for (const o of sorted) {
    const label = o.name ?? o.id;
    if (o.to <= o.from) out.push(`${label}: its end must come after its start`);
    else if (o.from < s0 - 1e-6 || o.to > s1 + 1e-6) out.push(`${label} sticks out of wall ${wall.id}`);
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.from < sorted[i - 1]!.to - 1e-6) out.push(`${sorted[i - 1]!.name ?? sorted[i - 1]!.id} and ${sorted[i]!.name ?? sorted[i]!.id} overlap`);
  }
  return out;
}

/* ---- hit tests ---- */

const distToRect = (r: Rect, x: number, y: number): number => Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3]));

/** The wall nearest to (x, y) within `tol` of its rect, or null. */
export function hitWall(walls: readonly Wall[], x: number, y: number, tol: number): Wall | null {
  let best: Wall | null = null;
  let bd = Infinity;
  for (const w of walls) {
    const d = distToRect(w.rect, x, y);
    if (d > tol) continue;
    if (!best || d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && area(w.rect) < area(best.rect))) {
      bd = d;
      best = w;
    }
  }
  return best;
}

/** The opening at (x, y): on its wall's axis between from − tol and to + tol, across the wall within tol. */
export function hitOpening(walls: readonly Wall[], x: number, y: number, tol: number): { wall: Wall; opening: Opening } | null {
  let best: { wall: Wall; opening: Opening } | null = null;
  let bd = Infinity;
  for (const w of walls) {
    const ax = alongX(w.rect);
    const along = ax ? x : y;
    const across = ax ? y : x;
    const [c0, c1] = ax ? [w.rect[1], w.rect[3]] : [w.rect[0], w.rect[2]];
    const dAcross = Math.max(c0 - across, 0, across - c1);
    if (dAcross > tol) continue;
    for (const o of w.openings) {
      const dAlong = Math.max(o.from - along, 0, along - o.to);
      if (dAlong > tol) continue;
      const d = Math.hypot(dAlong, dAcross);
      if (d < bd) {
        bd = d;
        best = { wall: w, opening: o };
      }
    }
  }
  return best;
}

const area = (r: Rect): number => (r[2] - r[0]) * (r[3] - r[1]);

/** The smallest fixture whose footprint (grown by `tol`) contains (x, y). */
export function hitFixture(fixtures: readonly Fixture[], x: number, y: number, tol: number): Fixture | null {
  let best: Fixture | null = null;
  for (const f of fixtures) {
    if (distToRect(f.rect, x, y) > tol) continue;
    if (!best || area(f.rect) < area(best.rect)) best = f;
  }
  return best;
}

/** Index of the room rectangle containing (x, y) (the smallest when they overlap), or -1. */
export function hitRect(rects: readonly Rect[], x: number, y: number): number {
  let best = -1;
  for (let i = 0; i < rects.length; i++) {
    if (!inRectInclusive(rects[i]!, x, y)) continue;
    if (best < 0 || area(rects[i]!) < area(rects[best]!)) best = i;
  }
  return best;
}

/* ---- snapping candidates ---- */

/**
 * Edge positions to snap to: every room rectangle, wall face and (optionally) fixture edge on the floor, except
 * the thing being edited (`skip` returns true for it).
 */
export function snapCandidates(
  plan: FloorPlan,
  skip: { rect?: { room: string; index: number }; wall?: string; fixture?: string } = {},
  withFixtures = false,
): { x: number[]; y: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (r: Rect) => {
    xs.push(r[0], r[2]);
    ys.push(r[1], r[3]);
  };
  for (const r of plan.rooms) r.rects.forEach((q, i) => (skip.rect?.room === r.key && skip.rect.index === i ? null : add(q)));
  for (const w of plan.walls) if (w.id !== skip.wall) add(w.rect);
  if (withFixtures) for (const f of plan.fixtures) if (f.id !== skip.fixture) add(f.rect);
  return { x: xs, y: ys };
}

/* ---- new things ---- */

/** `base`, or `base-2`, `base-3`… whichever isn't taken. */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const clean = base.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 36) || "item";
  if (!set.has(clean)) return clean;
  for (let i = 2; ; i++) if (!set.has(`${clean}-${i}`)) return `${clean}-${i}`;
}

/** Every id on the floor (rooms, walls, openings, fixtures); new ids must avoid all of them. */
export function allIds(plan: FloorPlan): string[] {
  return [...plan.rooms.map((r) => r.key), ...plan.walls.map((w) => w.id), ...plan.walls.flatMap((w) => w.openings.map((o) => o.id)), ...plan.fixtures.map((f) => f.id)];
}

/** A new door (82 cm) or window (120 cm) in the middle of the wall. */
export function newOpening(kind: "door" | "window", wall: Wall, plan: FloorPlan, roomKey: string): Opening {
  const span = wallSpan(wall);
  const width = kind === "door" ? 0.82 : 1.2;
  const { from, to } = clampOpening(span, (span[0] + span[1]) / 2 - width / 2, width);
  const id = uniqueId(`${roomKey}-${kind}`, allIds(plan));
  if (kind === "door") {
    // Open into the room by default: towards the side of the wall the room is on.
    const rects = room(plan, roomKey).rects;
    const ax = alongX(wall.rect);
    const mid = (from + to) / 2;
    const plus = ax ? onRoom(rects, mid, wall.rect[3] + 0.1) : onRoom(rects, wall.rect[2] + 0.1, mid);
    return { kind: "door", id, name: "Door", from, to, height: 2.04, hinge: "start", swing: plus ? 1 : -1 };
  }
  return { kind: "window", id, name: "Window", from, to, sill: 0.9, top: 2.1 };
}

export type FixtureKind = (typeof FIXTURE_KINDS)[number];

/** Kinds offered by "Add fixture" (chimney, stair hole and railing are floor-wide and stay with the skill). */
export const ADDABLE_FIXTURES: readonly FixtureKind[] = ["post", "beam", "counter", "radiator", "shelf", "skylight", "light", "curtain", "other"];

export const FIXTURE_LABEL: Record<FixtureKind, string> = {
  post: "Post",
  beam: "Beam",
  counter: "Counter",
  radiator: "Radiator",
  shelf: "Shelf",
  chimney: "Chimney",
  stairhole: "Stair hole",
  skylight: "Skylight",
  light: "Ceiling light",
  curtain: "Curtain",
  railing: "Railing",
  other: "Other",
};

/** Default size, heights and flags for a new fixture of `kind`, centred at (cx, cy); `ceil` is the ceiling there. */
export function newFixture(kind: FixtureKind, plan: FloorPlan, roomKey: string, cx: number, cy: number, ceil: number): Fixture {
  const d: Record<FixtureKind, { w: number; d: number; z0: number; z1: number; solid: boolean; surface: boolean; params?: Record<string, unknown> }> = {
    post: { w: 0.12, d: 0.12, z0: 0, z1: ceil, solid: true, surface: false },
    beam: { w: 1.2, d: 0.15, z0: Math.max(0, ceil - 0.16), z1: ceil, solid: true, surface: false },
    counter: { w: 0.6, d: 0.6, z0: 0, z1: 0.9, solid: true, surface: true },
    radiator: { w: 1.0, d: 0.1, z0: 0.1, z1: 0.6, solid: true, surface: false },
    shelf: { w: 0.8, d: 0.3, z0: 0, z1: 1.8, solid: true, surface: true },
    chimney: { w: 0.4, d: 0.4, z0: 0, z1: ceil, solid: true, surface: false },
    stairhole: { w: 1.0, d: 2.5, z0: 0, z1: 0.01, solid: true, surface: false },
    skylight: { w: 0.8, d: 1.0, z0: Math.max(0, ceil - 0.8), z1: ceil, solid: false, surface: false },
    light: { w: 0.38, d: 0.38, z0: Math.max(0, ceil - 0.07), z1: ceil, solid: false, surface: false },
    curtain: { w: 1.2, d: 0.06, z0: 0, z1: Math.min(ceil, 2.2), solid: true, surface: false, params: { state: "closed", color: "#cfc6b5" } },
    railing: { w: 1.0, d: 0.05, z0: 0, z1: 0.9, solid: true, surface: false },
    other: { w: 0.5, d: 0.5, z0: 0, z1: 1.0, solid: true, surface: false },
  };
  const s = d[kind];
  const x0 = snapCm(cx - s.w / 2);
  const y0 = snapCm(cy - s.d / 2);
  return {
    id: uniqueId(`${roomKey}-${kind}`, allIds(plan)),
    kind,
    name: FIXTURE_LABEL[kind],
    rect: [x0, y0, mm(x0 + s.w), mm(y0 + s.d)],
    z0: mm(s.z0),
    z1: mm(s.z1),
    solid: s.solid,
    surface: s.surface,
    roomKey,
    params: s.params ?? {},
  };
}

/** A new interior wall (12 cm thick, 1 m long) east-west through (cx, cy). */
export function newWall(plan: FloorPlan, roomKey: string, cx: number, cy: number): Wall {
  const x0 = snapCm(cx - 0.5);
  const y0 = snapCm(cy - 0.06);
  return { id: uniqueId(`w-${roomKey}`, allIds(plan)), rect: [x0, y0, mm(x0 + 1), mm(y0 + 0.12)], kind: "interior", openings: [] };
}

/** A door's swing for drawing: hinge, radius and the closed / open leaf directions (unit vectors). */
export function doorArc(wall: Wall, o: Extract<Opening, { kind: "door" }>): { hinge: [number, number]; r: number; closed: [number, number]; open: [number, number] } {
  const [x0, y0, x1, y1] = wall.rect;
  const ax = alongX(wall.rect);
  const at = o.hinge === "start" ? o.from : o.to;
  const dirAlong = o.hinge === "start" ? 1 : -1;
  const face = ax ? (o.swing === 1 ? y1 : y0) : o.swing === 1 ? x1 : x0;
  return {
    hinge: ax ? [at, face] : [face, at],
    r: Math.max(0.05, o.to - o.from - 0.02),
    closed: ax ? [dirAlong, 0] : [0, dirAlong],
    open: ax ? [0, o.swing] : [o.swing, 0],
  };
}
