/**
 * Plan edits the shape panel makes (add, delete, set numbers), as pure functions so they can be tested.
 */
import type { Ceiling, Fixture, FloorPlan, Opening, Rect, Wall } from "../../../shared/plan.ts";
import { ceilingAt, roomCeiling } from "../geometry/ceiling.ts";
import { boundsOf } from "../geometry/rect.ts";
import { applyDrag, type DragTarget } from "./drag.ts";
import {
  mm, newFixture, newOpening, newWall, nicheRect, removeRect, room, setWallRect, snapCm, updateRoom, updateWall, wallSpan, type FixtureKind,
} from "./geom.ts";
import type { ShapeSel } from "./useShapeEditor.ts";

export function addRect(plan: FloorPlan, key: string): { plan: FloorPlan; sel: ShapeSel } {
  const rects = room(plan, key).rects;
  const next = [...rects, nicheRect(rects)];
  return { plan: updateRoom(plan, key, { rects: next }), sel: { t: "rect", i: next.length - 1 } };
}

export function setRect(plan: FloorPlan, key: string, i: number, r: Rect): FloorPlan {
  return updateRoom(plan, key, { rects: room(plan, key).rects.map((q, j) => (j === i ? r : q)) });
}

export function deleteRect(plan: FloorPlan, key: string, i: number): FloorPlan {
  return updateRoom(plan, key, { rects: removeRect(room(plan, key).rects, i) });
}

/** A new wall in the middle of the room. */
export function addWall(plan: FloorPlan, key: string): { plan: FloorPlan; sel: ShapeSel } {
  const b = boundsOf(room(plan, key).rects);
  const w = newWall(plan, key, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
  return { plan: { ...plan, walls: [...plan.walls, w] }, sel: { t: "wall", id: w.id } };
}

/** New rect for a wall; null when it would turn a wall that has openings. */
export function setWall(plan: FloorPlan, id: string, patch: { rect?: Rect; kind?: Wall["kind"] }): FloorPlan | null {
  const w = plan.walls.find((x) => x.id === id);
  if (!w) return plan;
  const next = patch.rect ? setWallRect(w, patch.rect) : w;
  if (!next) return null;
  return updateWall(plan, { ...next, ...(patch.kind ? { kind: patch.kind } : {}) });
}

export function deleteWall(plan: FloorPlan, id: string): FloorPlan {
  return { ...plan, walls: plan.walls.filter((w) => w.id !== id) };
}

export function addOpening(plan: FloorPlan, key: string, wallId: string, kind: "door" | "window"): { plan: FloorPlan; sel: ShapeSel } {
  const w = plan.walls.find((x) => x.id === wallId);
  if (!w) return { plan, sel: null };
  const o = newOpening(kind, w, plan, key);
  return { plan: updateWall(plan, { ...w, openings: [...w.openings, o] }), sel: { t: "opening", wallId, id: o.id } };
}

export function setOpening(plan: FloorPlan, wallId: string, id: string, patch: Partial<Opening>): FloorPlan {
  const w = plan.walls.find((x) => x.id === wallId);
  if (!w) return plan;
  return updateWall(plan, { ...w, openings: w.openings.map((o) => (o.id === id ? ({ ...o, ...patch } as Opening) : o)) });
}

export function deleteOpening(plan: FloorPlan, wallId: string, id: string): FloorPlan {
  const w = plan.walls.find((x) => x.id === wallId);
  if (!w) return plan;
  return updateWall(plan, { ...w, openings: w.openings.filter((o) => o.id !== id) });
}

/** A new fixture in the middle of the room's largest rectangle. */
export function addFixture(plan: FloorPlan, key: string, kind: FixtureKind): { plan: FloorPlan; sel: ShapeSel } {
  const rects = room(plan, key).rects;
  const big = rects.toSorted((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0]!;
  const cx = (big[0] + big[2]) / 2;
  const cy = (big[1] + big[3]) / 2;
  const f = newFixture(kind, plan, key, cx, cy, ceilingAt(roomCeiling(plan, key), cx, cy));
  return { plan: { ...plan, fixtures: [...plan.fixtures, f] }, sel: { t: "fixture", id: f.id } };
}

export function setFixture(plan: FloorPlan, id: string, patch: Partial<Fixture>): FloorPlan {
  return { ...plan, fixtures: plan.fixtures.map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

export function deleteFixture(plan: FloorPlan, id: string): FloorPlan {
  return { ...plan, fixtures: plan.fixtures.filter((f) => f.id !== id) };
}

/** Deletes whatever is selected (a room keeps its last rectangle). */
export function deleteSelection(plan: FloorPlan, key: string, sel: ShapeSel): FloorPlan {
  if (!sel) return plan;
  if (sel.t === "rect") return deleteRect(plan, key, sel.i);
  if (sel.t === "wall") return deleteWall(plan, sel.id);
  if (sel.t === "opening") return deleteOpening(plan, sel.wallId, sel.id);
  return deleteFixture(plan, sel.id);
}

/** Arrow keys: moves the selection by (dx, dy), centimetre-rounded (openings only along their wall). */
export function nudgeSelection(plan: FloorPlan, key: string, sel: ShapeSel, dx: number, dy: number): FloorPlan {
  if (!sel) return plan;
  const target: DragTarget =
    sel.t === "rect" ? { t: "rectMove", room: key, i: sel.i } : sel.t === "wall" ? { t: "wallMove", id: sel.id } : sel.t === "fixture" ? { t: "fixtureMove", id: sel.id } : { t: "openingMove", wallId: sel.wallId, id: sel.id };
  return applyDrag(plan, target, dx, dy, { x: [], y: [] });
}

/* ---- ceiling ---- */

/** The ceiling being edited: the room's own one when it has it, else the floor's. */
export function editedCeiling(plan: FloorPlan, key: string): { ceiling: Ceiling; own: boolean } {
  const r = room(plan, key);
  return { ceiling: r.ceiling ?? plan.ceiling, own: r.ceiling != null };
}

export function setCeiling(plan: FloorPlan, key: string, own: boolean, ceiling: Ceiling): FloorPlan {
  return own ? updateRoom(plan, key, { ceiling }) : { ...plan, ceiling };
}

/** Turns the room's own ceiling on (a copy of the floor's) or off (back to the floor's). */
export function setOwnCeiling(plan: FloorPlan, key: string, own: boolean): FloorPlan {
  if (own) return updateRoom(plan, key, { ceiling: room(plan, key).ceiling ?? plan.ceiling });
  return { ...plan, rooms: plan.rooms.map((r) => (r.key === key ? withoutCeiling(r) : r)) };
}

function withoutCeiling<T extends { ceiling?: Ceiling }>(r: T): T {
  const { ceiling: _c, ...rest } = r;
  return rest as T;
}

/** Switches a ceiling between flat and gable, keeping the height. */
export function switchCeilingType(c: Ceiling, type: Ceiling["type"], fallback: Ceiling): Ceiling {
  if (c.type === type) return c;
  if (type === "flat") return { type: "flat", h: c.type === "gable" ? c.flatH : 2.5 };
  if (fallback.type === "gable") return { ...fallback, flatH: c.type === "flat" ? c.h : fallback.flatH };
  return { type: "gable", pitchDeg: 38, northEaveY: 0, northKneewallH: 1.0, southEaveY: 10, southKneewallH: 1.0, flatH: c.type === "flat" ? c.h : 2.5 };
}

/** Where an opening's start is, in cm from the room origin along its wall's axis. */
export function openingStartRel(wall: Wall, from: number, origin: readonly [number, number]): number {
  const ax = wall.rect[2] - wall.rect[0] >= wall.rect[3] - wall.rect[1];
  return Math.round((from - (ax ? origin[0] : origin[1])) * 1000) / 10;
}

/** The opening start for a typed value (cm from the room origin), clamped into the wall. */
export function openingFromRel(wall: Wall, cmFromOrigin: number, width: number, origin: readonly [number, number]): { from: number; to: number } {
  const ax = wall.rect[2] - wall.rect[0] >= wall.rect[3] - wall.rect[1];
  const span = wallSpan(wall);
  const from = mm((ax ? origin[0] : origin[1]) + cmFromOrigin / 100);
  const w = Math.min(width, span[1] - span[0]);
  const f = Math.max(span[0], Math.min(span[1] - w, snapCm(from)));
  return { from: mm(f), to: mm(f + w) };
}
