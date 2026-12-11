import { ON_TOP_KINDS, WALL_KINDS, type FurnitureKind, type Placement, type Rect } from "../../../shared/plan.ts";
import type { Vec2 } from "./rect.ts";
import { inRectStrict } from "./rect.ts";
import type { RoomContext } from "./room.ts";

/** Default bottom height of wall pieces when `placement.z` is null (the artifact's WZ table). */
export const WALL_Z_DEFAULT: Partial<Record<FurnitureKind, number>> = {
  wrail: 1.05, wrail2: 1.05, crail: 1.07, wtv: 0.8, wshelf: 1.5, wshelves: 1.2, wcab: 1.5, wart: 1.3, wlamp: 1.55, wmirror: 0.75,
};
/** Wall pieces on whose top things can stand (the artifact's SURFW). */
export const SURFACE_WALL_KINDS: readonly FurnitureKind[] = ["wshelf", "wshelves", "wcab"];
/** Pipe rails (the artifact's RAILS). */
export const RAIL_KINDS: readonly FurnitureKind[] = ["wrail", "wrail2", "crail"];
/** Floor pieces findTop prefers as a base (the artifact's surf()). */
export const TOP_HOST_KINDS: readonly FurnitureKind[] = ["box", "dresser", "nightstand", "desk", "table", "rtable", "shelf", "tvunit"];

/** The geometric part of a placement: centre, turn and footprint. */
export type Pose = Pick<Placement, "x" | "y" | "rot" | "w" | "d">;

export const isOnTop = (p: Pick<Placement, "kind">) => ON_TOP_KINDS.includes(p.kind);
export const isWallKind = (p: Pick<Placement, "kind">) => WALL_KINDS.includes(p.kind);
export const isRail = (p: Pick<Placement, "kind">) => RAIL_KINDS.includes(p.kind);

/** A piece standing on the floor that blocks walking and gaps (the artifact's onFloor()). */
export function isFloorPiece(p: Pick<Placement, "kind" | "h">): boolean {
  return p.kind !== "rug" && !isOnTop(p) && !isWallKind(p) && p.h >= 0.03;
}

/**
 * Piece-local (u along the width, v along the depth, v+ = front) to plan coordinates (the artifact's fp()).
 * With rot 0 the front faces +y (south); rot π faces north, i.e. the back is against a south wall.
 */
export function localToPlan(p: Pick<Pose, "x" | "y" | "rot">, u: number, v: number): Vec2 {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  return [p.x + u * c - v * s, p.y + u * s + v * c];
}

/** Plan to piece-local (u, v). */
export function planToLocal(p: Pick<Pose, "x" | "y" | "rot">, x: number, y: number): Vec2 {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const dx = x - p.x;
  const dy = y - p.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}

/** Grid of points over the footprint, edges included, at most `step` apart (the artifact's samples(), 4 cm). */
export function footprintSamples(p: Pose, step = 0.04): Vec2[] {
  const nu = Math.max(1, Math.ceil(p.w / step));
  const nv = Math.max(1, Math.ceil(p.d / step));
  const out: Vec2[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) out.push(localToPlan(p, -p.w / 2 + (p.w * i) / nu, -p.d / 2 + (p.d * j) / nv));
  return out;
}

/** (x, y) is inside the footprint, 5 mm in from its edges (the artifact's inItem()). */
export function inPlacement(p: Pose, x: number, y: number): boolean {
  const [u, v] = planToLocal(p, x, y);
  return Math.abs(u) < p.w / 2 - 0.005 && Math.abs(v) < p.d / 2 - 0.005;
}

/** Axis-aligned bounding box of the turned footprint. */
export function aabb(p: Pose): Rect {
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => localToPlan(p, (a! * p.w) / 2, (b! * p.d) / 2));
  return [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))];
}

/** What an on-top piece stands on. `base` is the placement under it, `fixtureId` the surface fixture; both null on the floor. */
export interface Surface {
  z: number;
  name: string | null;
  base: Placement | null;
  fixtureId: string | null;
}

/**
 * Highest surface under plan point (x, y), ignoring the placement `excludeId` (the artifact's surfaceAt): floor
 * pieces (not rugs) offer their top `h`, surface wall pieces (shelf, cabinet) their top `z0 + h`, `surface`
 * fixtures their `z1` (point strictly inside). The floor (z 0) when nothing is there.
 */
export function surfaceAtPoint(ctx: RoomContext, placements: readonly Placement[], x: number, y: number, excludeId?: string): Surface {
  let best: Surface = { z: 0, name: null, base: null, fixtureId: null };
  const up = (s: Surface) => {
    if (s.z > best.z) best = s;
  };
  for (const o of placements) {
    if (o.id === excludeId || !inPlacement(o, x, y)) continue;
    if (o.kind !== "rug" && !isOnTop(o) && !isWallKind(o)) up({ z: o.h, name: o.name, base: o, fixtureId: null });
    else if (SURFACE_WALL_KINDS.includes(o.kind)) up({ z: wallZ(o) + o.h, name: o.name, base: o, fixtureId: null });
  }
  for (const f of ctx.fixtures) {
    if (f.surface && inRectStrict(f.rect, x, y)) up({ z: f.z1, name: f.name, base: null, fixtureId: f.id });
  }
  return best;
}

/** Surface under the centre of `p` (it never stands on itself). */
export function surfaceAt(ctx: RoomContext, placements: readonly Placement[], p: Placement): Surface {
  return surfaceAtPoint(ctx, placements, p.x, p.y, p.id);
}

function wallZ(p: Placement): number {
  return p.z ?? WALL_Z_DEFAULT[p.kind] ?? 1.2;
}

/**
 * Height of the bottom of `p` (the artifact's z0()): wall pieces `p.z` or the kind's default, on-top pieces the
 * surface they stand on, everything else 0.
 */
export function placementZ0(ctx: RoomContext, placements: readonly Placement[], p: Placement): number {
  if (isWallKind(p)) return wallZ(p);
  if (isOnTop(p)) return surfaceAt(ctx, placements, p).z;
  return 0;
}

/** Alias of placementZ0 (the artifact's name). */
export const baseZ = placementZ0;

/**
 * Things standing on `p` move and turn with it. Call before changing `p`; the returned function takes the moved
 * `p` (same id) and returns all placements with `p` replaced and its riders moved (positions rounded to 1 mm, as
 * the artifact). On-top pieces carry nothing.
 */
export function carry(ctx: RoomContext, placements: readonly Placement[], p: Placement): (moved: Placement) => Placement[] {
  const riders = isOnTop(p)
    ? []
    : placements
        .filter((o) => o.id !== p.id && isOnTop(o) && surfaceAt(ctx, placements, o).base?.id === p.id)
        .map((o) => {
          const [u, v] = planToLocal(p, o.x, o.y);
          return { id: o.id, u, v, dr: o.rot - p.rot };
        });
  return (moved) =>
    placements.map((o) => {
      if (o.id === p.id) return moved;
      const r = riders.find((q) => q.id === o.id);
      if (!r) return o;
      const [x, y] = localToPlan(moved, r.u, r.v);
      return { ...o, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, rot: moved.rot + r.dr };
    });
}
