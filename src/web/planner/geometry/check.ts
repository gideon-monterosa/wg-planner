import type { Placement } from "../../../shared/plan.ts";
import {
  aabb, footprintSamples, inPlacement, isFloorPiece, isOnTop, isRail, isWallKind, localToPlan, placementZ0, planToLocal,
  surfaceAtPoint,
} from "./placement.ts";
import type { Vec2 } from "./rect.ts";
import { ceilingIn, fixtureAt, inDoorSwing, isFree, isWall, type RoomContext } from "./room.ts";

/** How a crail end is held: straight into a wall, an arm back to a wall beside it, or a foot down. */
export type RailEndMode = "wall" | "side" | "foot";
export type RailEndWant = RailEndMode | "auto";

/** One end of an angled rail (the artifact's railEnds() entry). End 0 is the back (-v), end 1 the front (+v). */
export interface RailEnd {
  /** Chosen mode (auto resolved). */
  mode: RailEndMode;
  /** What `params.mA` / `params.mB` asked for. */
  want: RailEndWant;
  /** Whether the chosen mode finds something to hold on to. */
  ok: boolean;
  /** Distance straight ahead to the wall or fixture it can go into (0 if none within 30 cm). */
  ahead: number;
  /** "wall" or the fixture's name ahead; null if nothing within 30 cm. */
  aheadName: string | null;
  /** Distance sideways to a wall or fixture (0 if none within 60 cm), the side (+1 = +u, -1 = -u) and its name. */
  side: number;
  sideDir: 1 | -1;
  sideName: string | null;
  /** Surface a foot would stand on (the floor = 0). */
  surfaceZ: number;
  surfaceName: string | null;
}

/** check() result (the artifact's check()). */
export interface CheckResult {
  /** Runs into a wall, outside the room or into a solid fixture (rails: the pipe itself). */
  wall: boolean;
  /** Top is above the lowest ceiling over the footprint. */
  tall: boolean;
  /** Lowest ceiling over the footprint. */
  ceil: number;
  /** Names of open doors whose swing it is in. */
  doors: string[];
  doorIds: string[];
  /** Names of pieces it overlaps in plan and height. */
  overlap: string[];
  overlapIds: string[];
  /** Wall pieces / rails: nothing to hang on (no wall 4 cm behind; crail: an end without hold). */
  float: boolean;
  /** Rails: the hanging clothes (about 45 cm wide) touch a wall or fixture. */
  clothes: boolean;
  /** crail only: its two ends. */
  ends: RailEnd[] | null;
  /** wall || tall: a real problem (red). */
  bad: boolean;
  /** Not bad but worth a look (orange): doors, overlap, float, clothes. */
  mid: boolean;
}

export interface CheckOptions {
  /** Footprint sampling step (the artifact: 4 cm; 10 cm while auto-placing). */
  step?: number;
}

/** Solid thing a rail at height `rz` can attach to at (x, y): "wall", a fixture name, or null. */
function railHold(ctx: RoomContext, x: number, y: number, rz: number): string | null {
  if (isWall(ctx, x, y)) return "wall";
  const f = ctx.fixtures.find(
    (q) => q.solid && q.kind !== "curtain" && q.kind !== "skylight" && q.kind !== "light" && x > q.rect[0] && x < q.rect[2] && y > q.rect[1] && y < q.rect[3] && rz > q.z0 + 0.02 && rz < q.z1 - 0.02,
  );
  return f ? f.name : null;
}

/**
 * The two ends of an angled rail (crail): auto goes into a wall/fixture within 8 cm ahead, else an arm to a wall
 * within 35 cm beside, else a foot down (searching 30 cm ahead and 60 cm beside, as the artifact).
 */
export function railEnds(ctx: RoomContext, placements: readonly Placement[], p: Placement): RailEnd[] {
  const rz = placementZ0(ctx, placements, p) + p.h;
  return ([-1, 1] as const).map((sg) => {
    const P = localToPlan(p, 0, (sg * p.d) / 2);
    const A = localToPlan(p, 0, sg);
    const dir: Vec2 = [A[0] - p.x, A[1] - p.y];
    let t: number | null = null;
    let tn: string | null = null;
    for (let k = 0; k <= 30; k++) {
      const q = k * 0.01;
      const h = railHold(ctx, P[0] + dir[0] * (q + 0.003), P[1] + dir[1] * (q + 0.003), rz);
      if (h) {
        t = q;
        tn = h;
        break;
      }
    }
    const Pi = localToPlan(p, 0, sg * (p.d / 2 - 0.03));
    const U = localToPlan(p, 1, sg * (p.d / 2 - 0.03));
    const ud: Vec2 = [U[0] - Pi[0], U[1] - Pi[1]];
    let sd: number | null = null;
    let sdir: 1 | -1 = 1;
    let sn: string | null = null;
    for (const sx of [1, -1] as const) {
      for (let k = 0; k <= 60; k++) {
        const q = k * 0.01;
        const h = railHold(ctx, Pi[0] + ud[0] * sx * (q + 0.003), Pi[1] + ud[1] * sx * (q + 0.003), rz);
        if (h) {
          if (sd == null || q < sd) {
            sd = q;
            sdir = sx;
            sn = h;
          }
          break;
        }
      }
    }
    const raw = (sg < 0 ? p.params.mA : p.params.mB) as unknown;
    const want: RailEndWant = raw === "wall" || raw === "side" || raw === "foot" ? raw : "auto";
    const mode: RailEndMode = want === "auto" ? (t != null && t <= 0.08 ? "wall" : sd != null && sd <= 0.35 ? "side" : "foot") : want;
    const su = surfaceAtPoint(ctx, placements, Pi[0], Pi[1]);
    return {
      mode,
      want,
      ok: mode === "wall" ? t != null : mode === "side" ? sd != null : true,
      ahead: t ?? 0,
      aheadName: tn,
      side: sd ?? 0,
      sideDir: sdir,
      sideName: sn,
      surfaceZ: su.z,
      surfaceName: su.name,
    };
  });
}

/** Fit check of `p` against the room and the other placements (by id). */
export function check(ctx: RoomContext, placements: readonly Placement[], p: Placement, opts: CheckOptions = {}): CheckResult {
  const sp = footprintSamples(p, opts.step ?? 0.04);
  const top = isOnTop(p);
  const wl = isWallKind(p);
  const flat = p.kind === "rug" || top || p.h < 0.03;
  const a0 = placementZ0(ctx, placements, p);
  const a1 = a0 + p.h;
  const hitZ = (q: Vec2, lo: number, hi: number) => fixtureAt(ctx, q[0], q[1], lo, hi) != null;
  let wall = false;
  let float = false;
  let clothes = false;
  let ends: RailEnd[] | null = null;
  const behind = () => {
    const b = localToPlan(p, 0, -p.d / 2 - 0.04);
    return !isWall(ctx, b[0], b[1]);
  };
  if (isRail(p)) {
    const axis = Array.from({ length: 21 }, (_, i) =>
      p.kind === "crail" ? localToPlan(p, 0, -p.d / 2 + 0.03 + ((p.d - 0.06) * i) / 20) : localToPlan(p, -p.w / 2 + 0.03 + ((p.w - 0.06) * i) / 20, -p.d / 2 + 0.28),
    );
    wall = axis.some((q) => isWall(ctx, q[0], q[1]) || hitZ(q, a1 - 0.03, a1 + 0.03));
    const inside = sp.filter((q) => p.kind !== "crail" || Math.abs(planToLocal(p, q[0], q[1])[1]) < p.d / 2 - 0.03);
    clothes = p.params.clothes !== false && inside.some((q) => isWall(ctx, q[0], q[1]) || hitZ(q, a0, a1 - 0.03));
    if (p.kind === "crail") {
      ends = railEnds(ctx, placements, p);
      float = ends.some((e) => !e.ok);
    } else float = behind();
  } else {
    if (wl) {
      wall = sp.some((q) => isWall(ctx, q[0], q[1]) || hitZ(q, a0, a1));
      float = behind();
    } else if (!top) {
      wall = sp.some((q) => !isFree(ctx, q[0], q[1]) || fixtureAt(ctx, q[0], q[1], a0, a1, true) != null);
    }
  }
  const ceil = Math.min(...sp.map((q) => ceilingIn(ctx, q[0], q[1])));
  const tall = a1 > ceil + 0.001;
  const doorIds: string[] = [];
  const doors: string[] = [];
  if (!flat && a0 < 2.0) {
    for (const q of sp) {
      for (const d of inDoorSwing(ctx, q[0], q[1])) {
        if (doorIds.includes(d.id)) continue;
        doorIds.push(d.id);
        doors.push(d.name);
      }
    }
  }
  const over = flat
    ? []
    : placements.filter((o) => {
        if (o.id === p.id || o.kind === "rug" || isOnTop(o) || o.h < 0.03) return false;
        const b0 = placementZ0(ctx, placements, o);
        if (Math.min(a1, b0 + o.h) - Math.max(a0, b0) < 0.01) return false;
        return sp.some((q) => inPlacement(o, q[0], q[1]));
      });
  const bad = wall || tall;
  return {
    wall, tall, ceil, doors, doorIds,
    overlap: over.map((o) => o.name),
    overlapIds: over.map((o) => o.id),
    float, clothes, ends, bad,
    mid: !bad && (doors.length > 0 || over.length > 0 || float || clothes),
  };
}

/** Free run from an edge midpoint of the bounding box to the next wall, fixture or floor piece. */
export interface Gap {
  /** Start point (on the bounding box edge). */
  x: number;
  y: number;
  /** Free distance in metres (0..7, 5 mm steps). */
  dist: number;
}

/** Clearances west/east/north/south from the piece's bounding box (the artifact's gaps()). */
export function gaps(ctx: RoomContext, placements: readonly Placement[], p: Placement): { W: Gap; E: Gap; N: Gap; S: Gap } {
  const b = aabb(p);
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;
  const st = 0.005;
  const blockers = p.kind === "rug" ? [] : placements.filter((o) => o.id !== p.id && isFloorPiece(o));
  const run = (x: number, y: number, dx: number, dy: number): Gap => {
    let d = 0;
    while (d < 7) {
      const qx = x + dx * (d + st);
      const qy = y + dy * (d + st);
      if (!isFree(ctx, qx, qy) || blockers.some((o) => inPlacement(o, qx, qy))) break;
      d += st;
    }
    return { x, y, dist: d };
  };
  return { W: run(b[0], cy, -1, 0), E: run(b[2], cy, 1, 0), N: run(cx, b[1], 0, -1), S: run(cx, b[3], 0, 1) };
}

/** Snap distance to walls (the artifact's snapWalls: under 7 cm). */
export const WALL_SNAP = 0.07;

/** Moves `p` flush against a wall/piece closer than 7 cm on W (else E) and N (else S); returns the moved copy. */
export function snapToWalls(ctx: RoomContext, placements: readonly Placement[], p: Placement): Placement {
  const g = gaps(ctx, placements, p);
  let { x, y } = p;
  if (g.W.dist < WALL_SNAP && g.W.dist > 0) x -= g.W.dist;
  else if (g.E.dist < WALL_SNAP && g.E.dist > 0) x += g.E.dist;
  if (g.N.dist < WALL_SNAP && g.N.dist > 0) y -= g.N.dist;
  else if (g.S.dist < WALL_SNAP && g.S.dist > 0) y += g.S.dist;
  return x === p.x && y === p.y ? p : { ...p, x, y };
}
