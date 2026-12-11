import type { Ceiling, Fixture, FloorPlan, Rect, Wall } from "../../../shared/plan.ts";
import { ceilingAt, roomCeiling } from "./ceiling.ts";
import { boundsOf, clipRect, inRectInclusive, inRectStrict, rectsTouch, unionArea, unionLength, type Vec2 } from "./rect.ts";

/** Fixtures that never block anything (they sit on the ceiling). */
export const NON_BLOCKING_FIXTURE_KINDS: readonly Fixture["kind"][] = ["skylight", "light"];
/**
 * Solid fixtures starting below this height block the floor itself (isFree), whatever their top: the artifact's
 * obst() list (post, counter, radiator at 0.10 m, corner shelf). Higher ones (beams) only block in their z range.
 */
export const LOW_FIXTURE_Z = 0.5;
/** Fixture kinds whose footprint is not usable floor (subtracted by netFloorArea), like the artifact's counter. */
export const NON_FLOOR_FIXTURE_KINDS: readonly Fixture["kind"][] = ["counter", "chimney", "stairhole"];
/** A door leaf is this much narrower than its opening (the artifact: 82 cm openings, 80 cm swing radius). */
export const DOOR_LEAF_INSET = 0.02;

/** A door's swing, derived from a wall Opening (the artifact's DOORS entries). */
export interface DoorSwing {
  id: string;
  /** `opening.name`, else the id. Used in check() messages. */
  name: string;
  wallId: string;
  /** Hinge point on the face of the wall the leaf opens to. */
  hinge: Vec2;
  /** Unit vector from the hinge along the closed leaf (towards the other jamb). */
  closedDir: Vec2;
  /** Unit vector from the hinge along the leaf opened 90°. */
  openDir: Vec2;
  /** Leaf width = swing radius. */
  width: number;
  height: number;
  /** Marked "closed / not in use" in the layout: its swing doesn't count. */
  closed: boolean;
}

/** Everything about one room the checks need; build once per (plan, roomKey, closedDoors) with buildRoomContext. */
export interface RoomContext {
  plan: FloorPlan;
  roomKey: string;
  ceiling: Ceiling;
  /** The room's floor rectangles (union = the floor). */
  rects: Rect[];
  bounds: Rect;
  /** Walls touching the room's bounds (within 0.3 m), with their openings. */
  walls: Wall[];
  /** Doors whose swing reaches into the room, closed ones included (flagged). */
  doors: DoorSwing[];
  /** Fixtures of the room (roomKey) or overlapping/touching its floor. */
  fixtures: Fixture[];
  closedDoors: ReadonlySet<string>;
}

export function roomRects(plan: FloorPlan, roomKey: string): Rect[] {
  const room = plan.rooms.find((r) => r.key === roomKey);
  if (!room) throw new Error(`Unknown room "${roomKey}"`);
  return room.rects;
}

export function roomBounds(plan: FloorPlan, roomKey: string): Rect {
  return boundsOf(roomRects(plan, roomKey));
}

/** Floor area of the room: the union of its rectangles. */
export function roomArea(plan: FloorPlan, roomKey: string): number {
  return unionArea(roomRects(plan, roomKey));
}

/**
 * Usable floor area: roomArea minus the floor taken by NON_FLOOR_FIXTURE_KINDS fixtures of the room (the artifact
 * subtracted the Wäscheabwurf counter's footprint for its "21.7 / 22.0 m²" figure).
 */
export function netFloorArea(plan: FloorPlan, roomKey: string): number {
  const rects = roomRects(plan, roomKey);
  let a = unionArea(rects);
  for (const f of roomFixtures(plan, roomKey, rects)) {
    if (!NON_FLOOR_FIXTURE_KINDS.includes(f.kind) || f.z0 > 0.01) continue;
    a -= unionArea(rects.map((r) => clipRect(r, f.rect)).filter((r): r is Rect => r != null));
  }
  return a;
}

/**
 * Floor area where the ceiling is at least `minH` (the artifact's "area with ceiling ≥ 2.20 m"): rows of `step`
 * (2 cm) across the room, each counted with its full covered width when the ceiling over the row is high enough.
 */
export function areaWithHeadroom(plan: FloorPlan, roomKey: string, minH: number, step = 0.02): number {
  const rects = roomRects(plan, roomKey);
  const ceiling = roomCeiling(plan, roomKey);
  const b = boundsOf(rects);
  let a = 0;
  for (let y = b[1] + step / 2; y < b[3]; y += step) {
    const xs = rects.filter((r) => y >= r[1] && y < r[3]).map((r): [number, number] => [r[0], r[2]]);
    if (!xs.length) continue;
    const midX = (b[0] + b[2]) / 2;
    if (ceilingAt(ceiling, midX, y) >= minH) a += unionLength(xs) * step;
  }
  return a;
}

function roomFixtures(plan: FloorPlan, roomKey: string, rects: readonly Rect[]): Fixture[] {
  // Own fixtures; unassigned ones touching the floor; other rooms' ones only if they reach into this floor.
  return plan.fixtures.filter(
    (f) => f.roomKey === roomKey || rects.some((r) => (f.roomKey ? clipRect(r, f.rect) != null : rectsTouch(r, f.rect, 0.01))),
  );
}

/** Door swing for a door opening in a wall (the long side of the wall's rect is its direction). */
export function doorSwing(wall: Wall, opening: Extract<Wall["openings"][number], { kind: "door" }>, closed: boolean): DoorSwing {
  const [x0, y0, x1, y1] = wall.rect;
  const alongX = x1 - x0 >= y1 - y0;
  const at = opening.hinge === "start" ? opening.from : opening.to;
  const dirAlong = opening.hinge === "start" ? 1 : -1;
  const face = alongX ? (opening.swing === 1 ? y1 : y0) : opening.swing === 1 ? x1 : x0;
  return {
    id: opening.id,
    name: opening.name ?? opening.id,
    wallId: wall.id,
    hinge: alongX ? [at, face] : [face, at],
    closedDir: alongX ? [dirAlong, 0] : [0, dirAlong],
    openDir: alongX ? [0, opening.swing] : [opening.swing, 0],
    width: Math.max(0.05, opening.to - opening.from - DOOR_LEAF_INSET),
    height: opening.height,
    closed,
  };
}

/** Build the per-room context once; `closedDoors` are door ids whose swing doesn't count. */
export function buildRoomContext(plan: FloorPlan, roomKey: string, closedDoors: Iterable<string> = []): RoomContext {
  const rects = roomRects(plan, roomKey);
  const bounds = boundsOf(rects);
  const closed = new Set(closedDoors);
  const onFloor = (x: number, y: number) => rects.some((r) => inRectInclusive(r, x, y));
  const walls = plan.walls.filter((w) => rectsTouch(bounds, w.rect, 0.3));
  const doors: DoorSwing[] = [];
  for (const w of walls) {
    for (const o of w.openings) {
      if (o.kind !== "door") continue;
      const d = doorSwing(w, o, closed.has(o.id));
      const k = d.width * 0.35;
      const probe: Vec2 = [d.hinge[0] + (d.closedDir[0] + d.openDir[0]) * k, d.hinge[1] + (d.closedDir[1] + d.openDir[1]) * k];
      if (onFloor(probe[0], probe[1])) doors.push(d);
    }
  }
  return { plan, roomKey, ceiling: roomCeiling(plan, roomKey), rects, bounds, walls, doors, fixtures: roomFixtures(plan, roomKey, rects), closedDoors: closed };
}

/** On the room's floor (edges included). */
export function isOnFloor(ctx: RoomContext, x: number, y: number): boolean {
  return ctx.rects.some((r) => inRectInclusive(r, x, y));
}

/** Not on the room's floor: a wall, or outside the room (the artifact's isWall). */
export function isWall(ctx: RoomContext, x: number, y: number): boolean {
  return !isOnFloor(ctx, x, y);
}

/** The fixture blocks the floor itself (the artifact's obst()): solid, not a curtain, starting below LOW_FIXTURE_Z. */
export function blocksFloor(f: Fixture): boolean {
  return f.solid && !NON_BLOCKING_FIXTURE_KINDS.includes(f.kind) && f.kind !== "curtain" && f.z0 < LOW_FIXTURE_Z;
}

/** On the floor and not inside a floor-blocking fixture (the artifact's free()). */
export function isFree(ctx: RoomContext, x: number, y: number): boolean {
  return isOnFloor(ctx, x, y) && !ctx.fixtures.some((f) => blocksFloor(f) && inRectStrict(f.rect, x, y));
}

/**
 * The solid fixture at (x, y) whose height range overlaps [lo, hi] by more than 5 mm (the artifact's hitZ over
 * obstZ(), which includes the curtain). `floorPiece`: floor-blocking fixtures count from z 0 (a rug over the
 * radiator still hits it, as in the artifact) and curtains are ignored (the artifact only checked them for wall
 * pieces and rails).
 */
export function fixtureAt(ctx: RoomContext, x: number, y: number, lo: number, hi: number, floorPiece = false): Fixture | undefined {
  return ctx.fixtures.find((f) => {
    if (!f.solid || NON_BLOCKING_FIXTURE_KINDS.includes(f.kind)) return false;
    if (floorPiece && f.kind === "curtain") return false;
    if (!inRectStrict(f.rect, x, y)) return false;
    const z0 = floorPiece && blocksFloor(f) ? 0 : f.z0;
    return Math.min(hi, f.z1) - Math.max(lo, z0) > 0.005;
  });
}

/** Open doors whose swing (quarter disc of radius width, 1 cm slack) contains (x, y) (the artifact's inDoor). */
export function inDoorSwing(ctx: RoomContext, x: number, y: number): DoorSwing[] {
  return ctx.doors.filter((d) => {
    if (d.closed) return false;
    const dx = x - d.hinge[0];
    const dy = y - d.hinge[1];
    return dx * dx + dy * dy <= d.width * d.width && dx * d.closedDir[0] + dy * d.closedDir[1] >= -0.01 && dx * d.openDir[0] + dy * d.openDir[1] >= -0.01;
  });
}

/** Ceiling height over (x, y) in this room. */
export function ceilingIn(ctx: RoomContext, x: number, y: number): number {
  return ceilingAt(ctx.ceiling, x, y);
}
