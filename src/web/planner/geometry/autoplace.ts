import type { Placement } from "../../../shared/plan.ts";
import { check } from "./check.ts";
import { inPlacement, isFloorPiece, isOnTop, localToPlan, SURFACE_WALL_KINDS, TOP_HOST_KINDS } from "./placement.ts";
import type { Vec2 } from "./rect.ts";
import { isWall, type RoomContext } from "./room.ts";

export interface AutoPlaceOptions {
  /** Search outward from this point; default: the centre of the room's largest rectangle (the artifact: 4.4, 3). */
  near?: Vec2;
}

/** Centre of the room's largest rectangle. */
export function roomFocus(ctx: RoomContext): Vec2 {
  const r = ctx.rects.toSorted((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0]!;
  return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
}

const round = (v: number, d: number) => +v.toFixed(d);
const fits = (ctx: RoomContext, placements: readonly Placement[], p: Placement, wall: boolean) => {
  const r = check(ctx, placements, p, { step: 0.1 });
  return !r.bad && !r.doors.length && !r.overlap.length && (!wall || !r.float);
};

/**
 * First spot on a 10 cm grid, nearest to `near` first, where `p` (keeping its turn) is not bad, not in a door
 * swing and overlaps nothing (the artifact's findSpot). Falls back to `near`. Returns a moved copy.
 */
export function findFreeSpot(ctx: RoomContext, placements: readonly Placement[], p: Placement, opts: AutoPlaceOptions = {}): Placement {
  const near = opts.near ?? roomFocus(ctx);
  const [bx0, by0, bx1, by1] = ctx.bounds;
  const c: Vec2[] = [];
  for (let y = by0 + 0.3; y <= by1; y += 0.1) for (let x = bx0 + 0.3; x <= bx1; x += 0.1) c.push([x, y]);
  c.sort((a, b) => Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]));
  for (const [x, y] of c) {
    const q = { ...p, x: round(x, 2), y: round(y, 2) };
    if (fits(ctx, placements, q, false)) return q;
  }
  return { ...p, x: near[0], y: near[1] };
}

/**
 * Wall pieces: tries a 5 cm grid (nearest to `near` first) and the four turns, pushes the piece back until its
 * back is against a wall within 60 cm, and keeps the first spot that is not bad, clear of doors and overlaps,
 * and has a wall behind (the artifact's findWallSpot). Falls back to the south edge of the room, facing north.
 */
export function findWallSpot(ctx: RoomContext, placements: readonly Placement[], p: Placement, opts: AutoPlaceOptions = {}): Placement {
  const near = opts.near ?? roomFocus(ctx);
  const [bx0, by0, bx1, by1] = ctx.bounds;
  const c: Vec2[] = [];
  for (let y = by0 + 0.05; y <= by1; y += 0.05) for (let x = bx0 + 0.05; x <= bx1; x += 0.05) c.push([x, y]);
  c.sort((a, b) => Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]));
  for (const [x0, y0] of c) {
    for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const bv: Vec2 = [Math.sin(rot), -Math.cos(rot)];
      const e = localToPlan({ x: x0, y: y0, rot }, 0, -p.d / 2);
      let t = 0;
      while (t < 0.6 && !isWall(ctx, e[0] + bv[0] * (t + 0.005), e[1] + bv[1] * (t + 0.005))) t += 0.01;
      if (t >= 0.6) continue;
      const q = { ...p, rot, x: round(x0 + bv[0] * (t - 0.01), 3), y: round(y0 + bv[1] * (t - 0.01), 3) };
      if (fits(ctx, placements, q, true)) return q;
    }
  }
  return { ...p, x: near[0], y: by1 - p.d / 2, rot: Math.PI };
}

/**
 * On-top pieces: put `p` on the selected piece (a surface wall piece: just in front of its centre; a floor piece:
 * on it), else on the first free table-like piece (TOP_HOST_KINDS under 1.3 m), else on any such piece, else on
 * the first surface fixture (the artifact used the counter). Offsets towards one end of the host so two things
 * fit (the artifact's findTop). Returns the moved copy, or null when there is nowhere to put it.
 */
export function findTop(ctx: RoomContext, placements: readonly Placement[], p: Placement, selected?: Placement | null): Placement | null {
  if (selected && SURFACE_WALL_KINDS.includes(selected.kind)) {
    const [x, y] = localToPlan(selected, 0, 0.02);
    return { ...p, x: round(x, 2), y: round(y, 2), rot: selected.rot };
  }
  const surf = (o: Placement) => TOP_HOST_KINDS.includes(o.kind) && o.h < 1.3;
  const used = (o: Placement) => placements.some((t) => t.id !== p.id && isOnTop(t) && inPlacement(o, t.x, t.y));
  const host = selected && isFloorPiece(selected) ? selected : (placements.find((o) => surf(o) && !used(o)) ?? placements.find(surf));
  if (!host) {
    const f = ctx.fixtures.find((q) => q.surface);
    if (!f) return null;
    return { ...p, x: round((f.rect[0] + f.rect[2]) / 2, 2), y: round((f.rect[1] + f.rect[3]) / 2, 2), rot: 0 };
  }
  const side = used(host) ? -1 : 1;
  const off = p.kind === "ttv" ? 0 : Math.max(0, host.w / 2 - p.w / 2 - 0.05);
  const [x, y] = localToPlan(host, side * off, 0);
  return { ...p, x: round(x, 2), y: round(y, 2), rot: host.rot };
}
