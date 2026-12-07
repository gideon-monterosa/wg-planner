/**
 * Design check: interior-design rules of thumb applied to a room's layout, ported from the "Zimmer 1 planner"
 * artifact (designCheck, reachMap, solidAt) and generalised to any room through its RoomContext: doors and windows
 * come from the room's wall openings instead of Zimmer 1's hard-coded ones. Pure, no DOM, no three.js.
 *
 *   const items = designCheck(ctx, layout.placements); // [{ status: "ok" | "mid" | "bad", title, detail, source }]
 *
 * The reach map (the 60 cm walking paths) is cached per (ctx, placements array), so calling it again for the same
 * layout is cheap.
 */
import type { Placement } from "../../shared/plan.ts";
import {
  aabb, ceilingIn, footprintSamples, inDoorSwing, inPlacement, isFloorPiece, isFree, isOnFloor, isOnTop, isWallKind,
  localToPlan, placementZ0, planToLocal, type RoomContext, type Vec2,
} from "./geometry.ts";

export type DesignStatus = "ok" | "mid" | "bad";

export interface DesignCheckItem {
  status: DesignStatus;
  title: string;
  detail: string;
  /** Where the rule comes from; missing for plain facts. */
  source?: string;
}

/** A door or window of the room, seen from inside: its centre on the inside wall face and the inward normal. */
export interface RoomOpening {
  id: string;
  name: string;
  kind: "door" | "window";
  /** The wall runs along x (opening `from`..`to` are x values) or along y. */
  alongX: boolean;
  from: number;
  to: number;
  /** Centre of the opening on the wall face towards the room. */
  center: Vec2;
  /** Unit vector from the wall into the room. */
  inward: Vec2;
  /** Windows: sill height; doors 0. */
  sill: number;
  /** Doors marked "closed / not in use" in the layout. */
  closed: boolean;
}

const DEG = 180 / Math.PI;
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
const angleDeg = (a: Vec2, b: Vec2) => Math.acos(clamp1((a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1))) * DEG;

/** Doors and windows in the room's walls, seen from inside (openings whose wall face borders the room's floor). */
export function roomOpenings(ctx: RoomContext): RoomOpening[] {
  const out: RoomOpening[] = [];
  for (const w of ctx.walls) {
    const [x0, y0, x1, y1] = w.rect;
    const alongX = x1 - x0 >= y1 - y0;
    for (const o of w.openings) {
      const mid = (o.from + o.to) / 2;
      // Try both faces: the one with the room's floor 10 cm beyond it is the inside face.
      const faces: [Vec2, Vec2][] = alongX
        ? [[[mid, y1], [0, 1]], [[mid, y0], [0, -1]]]
        : [[[x1, mid], [1, 0]], [[x0, mid], [-1, 0]]];
      const face = faces.find(([c, n]) => isOnFloor(ctx, c[0] + n[0] * 0.1, c[1] + n[1] * 0.1));
      if (!face) continue;
      out.push({
        id: o.id,
        name: o.name ?? o.id,
        kind: o.kind,
        alongX,
        from: o.from,
        to: o.to,
        center: face[0],
        inward: face[1],
        sill: o.kind === "window" ? o.sill : 0,
        closed: o.kind === "door" && ctx.closedDoors.has(o.id),
      });
    }
  }
  return out;
}

/** Signed distance from the opening's wall face into the room, and the coordinate along the wall. */
function relTo(o: RoomOpening, x: number, y: number): { depth: number; along: number } {
  return { depth: (x - o.center[0]) * o.inward[0] + (y - o.center[1]) * o.inward[1], along: o.alongX ? x : y };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Solid floor and the reach map                                                                                     */
/* ---------------------------------------------------------------------------------------------------------------- */

interface Blocker {
  p: Placement;
  box: [number, number, number, number];
}

function blockersOf(placements: readonly Placement[]): Blocker[] {
  return placements.filter(isFloorPiece).map((p) => ({ p, box: aabb(p) }));
}

/** Not walkable: a wall, a floor-blocking fixture or a floor piece (the artifact's solidAt). */
function solidAt(ctx: RoomContext, bl: readonly Blocker[], x: number, y: number): boolean {
  if (!isFree(ctx, x, y)) return true;
  for (const b of bl) if (x > b.box[0] && x < b.box[2] && y > b.box[1] && y < b.box[3] && inPlacement(b.p, x, y)) return true;
  return false;
}

/** Grid step, walker radius (60 cm path ≈ 2 × 29 cm + grid) and the minimum headroom for walking. */
const REACH_STEP = 0.05;
const REACH_R = 0.29;
const MIN_WALK_CEIL = 1.9;

type Reach = (x: number, y: number) => boolean;
const reachCache = new WeakMap<RoomContext, WeakMap<readonly Placement[], Reach>>();

/**
 * Where a person can walk from an open door on a 60 cm wide path (the artifact's reachMap): a 5 cm grid over the
 * room, a cell is walkable when a 29 cm ring around it is clear and the ceiling is at least 1.9 m; flood fill from
 * 40 cm inside each open door. The returned test accepts points within 30 cm of a reached cell.
 */
export function reachMap(ctx: RoomContext, placements: readonly Placement[]): Reach {
  let perCtx = reachCache.get(ctx);
  const hit = perCtx?.get(placements);
  if (hit) return hit;
  const bl = blockersOf(placements);
  const [x0, y0, x1, y1] = ctx.bounds;
  const st = REACH_STEP;
  const r = REACH_R;
  const nx = Math.ceil((x1 - x0) / st);
  const ny = Math.ceil((y1 - y0) / st);
  const ok = new Uint8Array(nx * ny);
  const seen = new Uint8Array(nx * ny);
  const ring: Vec2[] = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]];
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * st;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * st;
      if (ceilingIn(ctx, x, y) < MIN_WALK_CEIL) continue;
      if (ring.every(([a, b]) => !solidAt(ctx, bl, x + a, y + b))) ok[j * nx + i] = 1;
    }
  }
  const q: number[] = [];
  for (const d of roomOpenings(ctx)) {
    if (d.kind !== "door" || d.closed) continue;
    const ex = d.center[0] + d.inward[0] * 0.4;
    const ey = d.center[1] + d.inward[1] * 0.4;
    const i = Math.floor((ex - x0) / st);
    const j = Math.floor((ey - y0) / st);
    for (let dj = -3; dj <= 3; dj++) {
      for (let di = -3; di <= 3; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const k = jj * nx + ii;
        if (ok[k] && !seen[k]) {
          seen[k] = 1;
          q.push(k);
        }
      }
    }
  }
  while (q.length) {
    const k = q.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ii = i + a;
      const jj = j + b;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const kk = jj * nx + ii;
      if (ok[kk] && !seen[kk]) {
        seen[kk] = 1;
        q.push(kk);
      }
    }
  }
  const reach: Reach = (x, y) => {
    const ci = Math.floor((x - x0) / st);
    const cj = Math.floor((y - y0) / st);
    for (let dj = -6; dj <= 6; dj++) {
      for (let di = -6; di <= 6; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i >= 0 && j >= 0 && i < nx && j < ny && seen[j * nx + i]) return true;
      }
    }
    return false;
  };
  if (!perCtx) {
    perCtx = new WeakMap();
    reachCache.set(ctx, perCtx);
  }
  perCtx.set(placements, reach);
  return reach;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* The check                                                                                                         */
/* ---------------------------------------------------------------------------------------------------------------- */

const TV_KINDS = new Set<Placement["kind"]>(["tv", "tvunit", "wtv", "ttv"]);
const LAMP_KINDS = new Set<Placement["kind"]>(["lamp", "tlamp", "wlamp"]);

/** "a, b and c" without duplicates. */
const list = (names: string[]) => [...new Set(names)].join(", ");

/** The design check for a room's layout (the artifact's designCheck). */
export function designCheck(ctx: RoomContext, placements: readonly Placement[]): DesignCheckItem[] {
  const R: DesignCheckItem[] = [];
  const add = (status: DesignStatus, title: string, detail: string, source?: string) => R.push(source ? { status, title, detail, source } : { status, title, detail });
  const fp = (p: Placement, u: number, v: number) => localToPlan(p, u, v);
  const bl = blockersOf(placements);
  const solid = (x: number, y: number) => solidAt(ctx, bl, x, y);
  const free = (x: number, y: number) => isFree(ctx, x, y);
  const ceil = (q: Vec2) => ceilingIn(ctx, q[0], q[1]);

  const beds = placements.filter((p) => p.kind === "bed");
  const tvs = placements.filter((p) => TV_KINDS.has(p.kind));
  const desks = placements.filter((p) => p.kind === "desk");
  const rugs = placements.filter((p) => p.kind === "rug");
  const sofas = placements.filter((p) => p.kind === "sofa");
  const openings = roomOpenings(ctx);
  const doors = openings.filter((o) => o.kind === "door");
  const open = doors.filter((d) => !d.closed);
  const windows = openings.filter((o) => o.kind === "window");

  // 1 walking paths
  const reach = reachMap(ctx, placements);
  const targets: [string, Vec2[]][] = [];
  for (const f of beds) targets.push([f.name, [fp(f, f.w / 2 + 0.35, 0), fp(f, -f.w / 2 - 0.35, 0), fp(f, 0, f.d / 2 + 0.35)]]);
  for (const f of placements.filter((p) => p.kind === "pipe" || p.kind === "wardrobe")) targets.push([f.name, [fp(f, 0, f.d / 2 + 0.35)]]);
  for (const f of desks) targets.push([f.name, [fp(f, 0, f.d / 2 + 0.8), fp(f, f.w / 2 + 0.35, 0.1), fp(f, -f.w / 2 - 0.35, 0.1)]]);
  for (const f of sofas) targets.push([f.name, [fp(f, 0, f.d / 2 + 0.35)]]);
  const miss = targets.filter(([, pts]) => !pts.some((p) => reach(p[0], p[1]))).map((t) => t[0]);
  if (!doors.length) add("mid", "Walking paths", "This room has no door on the plan, so paths can't be checked.");
  else if (!open.length) add("bad", "Walking paths", doors.length === 1 ? "The door is closed." : doors.length === 2 ? "Both doors are closed." : "All doors are closed.");
  else
    add(
      miss.length ? "bad" : "ok",
      "Walking paths (60 cm)",
      miss.length
        ? `No 60 cm path from the door to: ${list(miss)}.`
        : "Every bed side, wardrobe front, desk and seat can be reached on a path at least 60 cm wide.",
      "60 cm is the usual minimum walkway (Houzz, Homes & Gardens).",
    );

  // 2-5 bed rules
  for (const f of beds) {
    const H = fp(f, 0, -f.d / 2 - 0.16);
    const head = !free(H[0], H[1]);
    const underWin = windows.some((w) => {
      const r = relTo(w, H[0], H[1]);
      return r.depth < 0.05 && r.depth > -0.35 && r.along > w.from - 0.07 && r.along < w.to + 0.08;
    });
    add(
      !head ? "bad" : underWin ? "mid" : "ok",
      `${f.name}: headboard`,
      !head
        ? "The headboard floats in the room with no wall behind it."
        : underWin
          ? "The headboard is against the window wall. That works, but a solid wall feels calmer, and check the radiator."
          : "The headboard is backed by a solid wall.",
      "Feng shui and designers both prefer a solid wall behind the bed.",
    );

    const sideRun = (sg: number) =>
      Math.max(
        ...[-0.35, -0.15, 0.05, 0.25, 0.4].map((t) => {
          const a = fp(f, sg * (f.w / 2 + 0.005), t * f.d);
          const b = fp(f, sg * (f.w / 2 + 1), t * f.d);
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          let d = 0;
          while (d < 1.5 && !solid(a[0] + dx * d, a[1] + dy * d)) d += 0.01;
          return d;
        }),
      );
    const sides = [sideRun(-1), sideRun(1)];
    const best = Math.max(...sides);
    const both = Math.min(...sides) >= 0.6;
    add(
      best >= 0.6 ? "ok" : "bad",
      `${f.name}: getting in`,
      best >= 0.6
        ? both
          ? "60 cm or more on both long sides."
          : `One long side has ${Math.round(best * 100)} cm. Fine for one person; the other side is against something.`
        : `Neither long side has 60 cm free (${Math.round(best * 100)} cm max).`,
      "At least 60 cm, ideally 70–80 cm, beside a bed (Casa Padrino, Homebuilding).",
    );

    if (open.length) {
      const P = fp(f, 0, -f.d / 2 + 0.35);
      const F0 = fp(f, 0, 1);
      const F: Vec2 = [F0[0] - f.x, F0[1] - f.y];
      let vis = false;
      let inl = false;
      for (const d of open) {
        const D = d.center;
        const v: Vec2 = [D[0] - P[0], D[1] - P[1]];
        const L = Math.hypot(...v);
        let occ = false;
        for (let t = 0.05; t < 0.93; t += 0.02) {
          if (!free(P[0] + v[0] * t, P[1] + v[1] * t)) {
            occ = true;
            break;
          }
        }
        if (occ) continue;
        const cos = (v[0] * F[0] + v[1] * F[1]) / L;
        if (Math.acos(clamp1(cos)) * DEG <= 110) vis = true;
        const lat = Math.abs(F[0] * v[1] - F[1] * v[0]);
        if (cos > 0 && lat < f.w / 2 + 0.15) inl = true;
      }
      add(
        vis && !inl ? "ok" : "mid",
        `${f.name}: view of the door`,
        vis && !inl
          ? "From the pillow you can see the door without lying in line with it (the “command position”)."
          : !vis
            ? "You can’t see the door from the pillow (walls are in the way). Some people find that cosy; designers suggest a mirror if it bothers you."
            : "The foot of the bed points straight at the door. Shift the bed sideways if you can.",
        "Command position: see the door, don’t line up with it (Homes & Gardens, Livingetc).",
      );
    }

    const hz = Math.min(...[-0.45, 0, 0.45].map((u) => ceil(fp(f, u * f.w, -f.d / 2 + 0.3))));
    add(
      hz >= 1.6 ? "ok" : hz >= 1.4 ? "mid" : "bad",
      `${f.name}: sitting up in bed`,
      hz >= 1.6
        ? `Ceiling above the pillows is ${hz.toFixed(2)} m: room to sit up and read.`
        : `Ceiling above the pillows is only ${hz.toFixed(2)} m. Cosy, but you may bump your head sitting up.`,
      "Attic beds are best under the higher part of the ceiling (Houzz).",
    );

    const rg = rugs.find((r) => inPlacement(r, f.x, f.y));
    if (rg) {
      const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const q = fp(rg, (a! * rg.w) / 2, (b! * rg.d) / 2);
        return planToLocal(f, q[0], q[1]);
      });
      const ext = [-f.w / 2 - Math.min(...cs.map((p) => p[0])), Math.max(...cs.map((p) => p[0])) - f.w / 2, Math.max(...cs.map((p) => p[1])) - f.d / 2];
      const op = [sides[0]! > 0.15, sides[1]! > 0.15, true];
      const need = ext.filter((e, i) => op[i] && e < 0.28).length;
      add(
        need ? "mid" : "ok",
        `${f.name}: rug`,
        need
          ? "The rug shows less than 30 cm beside or past the bed on an open side; a bigger rug would anchor the bed better."
          : "The rug extends 30 cm or more on the open sides, so it anchors the bed.",
        "Rug 30–45 cm past the bed sides (Houzz rug rules).",
      );
    } else add("mid", `${f.name}: rug`, "No rug under the bed. Optional, but a rug anchors the bed and is the first thing your feet touch.", "Houzz rug rules.");
  }
  if (!beds.length) add("mid", "Bed", "No bed in the room yet.");

  for (const o of sofas.filter((s) => s.w >= 1.2)) {
    const leg = o.style === "teddy";
    const on = rugs.some((r) =>
      [-0.35, 0, 0.35].some((u) => {
        const p = fp(o, u * o.w, leg ? o.d / 2 + 0.03 : o.d / 2 - 0.08);
        return inPlacement(r, p[0], p[1]);
      }),
    );
    if (leg)
      add(
        on ? "ok" : "mid",
        `${o.name}: rug`,
        on
          ? "The rug meets the front edge of this legless sofa, which ties the seating area together."
          : "No rug at the sofa’s front edge: start a rug right at (or just under) the front so the seating corner reads as one zone.",
        "Legless sofas: rug butted to or just under the front edge.",
      );
    else
      add(
        on ? "ok" : "mid",
        `${o.name}: rug`,
        on
          ? "The rug runs under the front legs, which ties the seating area together."
          : "No rug under the front legs: a rug that slips under them makes the seating corner feel like one zone.",
        "Front legs on the rug (Houzz rug rules).",
      );
  }

  // TV
  for (const t of tvs) {
    const r = tvGeometry(ctx, placements, t);
    const F0 = fp(t, 0, 1);
    const F: Vec2 = [F0[0] - t.x, F0[1] - t.y];
    const seats = [
      ...beds.map((b) => ({ p: fp(b, 0, -b.d / 2 + 0.45), eye: 1.1, n: b.name })),
      ...sofas.map((o) => ({ p: fp(o, 0, -0.05), eye: 1.05, n: o.name })),
    ];
    let best: { L: number; eye: number; n: string } | null = null;
    for (const sv of seats) {
      const v: Vec2 = [sv.p[0] - t.x, sv.p[1] - t.y];
      const L = Math.hypot(...v);
      if (angleDeg(v, F) < 35 && (!best || L < best.L)) best = { L, eye: sv.eye, n: sv.n };
    }
    if (!best) {
      add("mid", t.name, "Nothing to sit or lie on faces this TV.");
      continue;
    }
    const lo = r.diag * 1.5 * 0.0254;
    const hi = r.diag * 2.5 * 0.0254;
    const va = Math.atan((r.centerZ - best.eye) / best.L) * DEG;
    add(
      best.L >= lo && best.L <= hi ? "ok" : "mid",
      `${t.name}: distance`,
      `About ${best.L.toFixed(1)} m from the ${best.n}. For a ${Math.round(r.diag)}" 4K TV the comfortable range is ${lo.toFixed(1)}–${hi.toFixed(1)} m.`,
      "4K: 1.5–2.5 × the diagonal (Hisense).",
    );
    add(
      Math.abs(va) <= 15 ? "ok" : "mid",
      `${t.name}: height`,
      `Screen centre ${r.centerZ.toFixed(2)} m, eye level about ${best.eye.toFixed(2)} m (${va > 0 ? "+" : ""}${va.toFixed(0)}°). ${Math.abs(va) <= 15 ? "Comfortable." : "Raise or lower the screen."}`,
      "Centre near eye level, within about 15° (SMPTE via Homestyler, Wayfair).",
    );
  }

  // desk light: relative to the nearest window
  for (const f of desks) {
    const W = nearestWindow(windows, f.x, f.y);
    if (!W) {
      add("mid", `${f.name}: light`, "There’s no window in this room; plan a good desk lamp.", "Place monitors perpendicular to windows (OSHA).");
      continue;
    }
    const v: Vec2 = [W.center[0] - f.x, W.center[1] - f.y];
    const L = Math.hypot(...v);
    const U0 = fp(f, 0, -1);
    const a = angleDeg(v, [U0[0] - f.x, U0[1] - f.y]);
    const st: DesignStatus = L > 3.2 ? "ok" : a < 45 ? "mid" : a > 135 ? "mid" : "ok";
    add(
      st,
      `${f.name}: light`,
      L > 3.2
        ? "The window is far away, so there’s no glare; plan a good desk lamp."
        : a < 45
          ? "You’d face the window: the bright background tires the eyes."
          : a > 135
            ? "The window is behind you, which puts reflections on the screen."
            : "The window is to your side, the ideal angle for screens.",
      "Place monitors perpendicular to windows (OSHA).",
    );
  }

  // slope
  const tight = placements
    .filter((f) => f.h >= 1.3 && f.kind !== "tlamp" && f.kind !== "lamp" && !isWallKind(f))
    .filter((f) => Math.min(...footprintSamples(f, 0.1).map(ceil)) - f.h < 0.1);
  add(
    tight.length ? "mid" : "ok",
    "Tall pieces and the slope",
    tight.length
      ? `Crammed under the ceiling: ${list(tight.map((f) => f.name))}. Tall pieces look better with some air above.`
      : "Tall pieces stand under the full-height ceiling; low pieces sit under the slope.",
    "Low furniture under the eaves, tall under the peak (Houzz, Rooms To Go).",
  );

  // daylight: anything tall in the 50 cm in front of any window
  if (windows.length) {
    const blk = placements.filter((f) => {
      if (f.kind === "rug" || isOnTop(f)) return false;
      const z0 = placementZ0(ctx, placements, f);
      return windows.some((w) => {
        const above = w.sill + 0.05;
        if ((isWallKind(f) && z0 > above) || z0 + f.h <= above) return false;
        return footprintSamples(f, 0.05).some((p) => {
          const r = relTo(w, p[0], p[1]);
          return r.depth < 0.5 && r.depth > -0.05 && r.along > w.from && r.along < w.to;
        });
      });
    });
    add(
      blk.length ? "mid" : "ok",
      windows.length > 1 ? "Daylight from the windows" : "Daylight from the window",
      blk.length ? `Partly in front of the window: ${list(blk.map((f) => f.name))}.` : `Nothing tall stands in front of the window${windows.length > 1 ? "s" : ""}.`,
      "Don’t block natural light (Ideal Home).",
    );
  }

  // lighting
  const lamps = placements.filter((f) => LAMP_KINDS.has(f.kind)).length;
  add(
    lamps >= 2 ? "ok" : lamps === 1 ? "mid" : "bad",
    "Layered lighting",
    lamps >= 2
      ? `${lamps} lamps besides the ceiling light: soft light for evenings, task light for reading.`
      : lamps === 1
        ? "One lamp. Add a second light source so the room isn’t lit only from above."
        : "Only the ceiling light. Add a floor lamp and bedside lamps.",
    "Ambient + task + accent light (Homes & Gardens).",
  );

  // door swings (as check(): not rugs, on-top or flat pieces, nor wall pieces above 2 m)
  const inSwing = placements
    .filter((p) => p.kind !== "rug" && !isOnTop(p) && p.h >= 0.03 && placementZ0(ctx, placements, p) < 2.0)
    .filter((p) => footprintSamples(p, 0.05).some((q) => inDoorSwing(ctx, q[0], q[1]).length > 0))
    .map((p) => p.name);
  add(
    inSwing.length ? "mid" : "ok",
    "Door swings",
    inSwing.length ? `In a door’s swing: ${list(inSwing)}.` : open.length > 1 ? "The doors in use open fully." : "The door in use opens fully.",
  );
  return R;
}

/** Screen size and centre height of a TV piece (the artifact's sw/sh/diag/cz). */
export function tvGeometry(ctx: RoomContext, placements: readonly Placement[], t: Placement): { screenW: number; screenH: number; diag: number; centerZ: number } {
  const screenW = t.kind === "tvunit" ? (typeof t.params.sw === "number" ? t.params.sw : t.w * 0.85) : t.w;
  const screenH = t.kind === "wtv" ? t.h : t.kind === "ttv" ? t.h - 0.07 : screenW * 0.5625;
  const diag = screenW / 0.8716 / 0.0254;
  const z0 = placementZ0(ctx, placements, t);
  const centerZ = t.kind === "wtv" ? z0 + t.h / 2 : t.kind === "ttv" ? z0 + 0.07 + screenH / 2 : t.h - screenH / 2;
  return { screenW, screenH, diag, centerZ };
}

function nearestWindow(windows: readonly RoomOpening[], x: number, y: number): RoomOpening | undefined {
  let best: RoomOpening | undefined;
  let bd = Infinity;
  for (const w of windows) {
    const d = Math.hypot(w.center[0] - x, w.center[1] - y);
    if (d < bd) {
      bd = d;
      best = w;
    }
  }
  return best;
}

/** Number of "ok" items and the total, for the score chip. */
export function designScore(items: readonly DesignCheckItem[]): { good: number; total: number } {
  return { good: items.filter((i) => i.status === "ok").length, total: items.length };
}
