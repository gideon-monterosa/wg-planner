/**
 * Static room geometry from a FloorPlan: floors, walls cut to the ceiling (gable walls to the roof) with door and
 * window openings, door leaves and swing arcs, fixtures, the ceiling, and optional helpers (slope shading, headroom
 * contours, outside dimension lines). A generic version of the artifacts' `buildRoom()` (Zimmer 1) and `build()`
 * (Obergeschoss).
 *
 * Plan (x, y) → world (x, z); height → world y. Labels are returned as anchor points + text; the caller draws them.
 * Works for the whole floor or for one room (`focus`), where neighbouring rooms are drawn as dim floor only.
 *
 * The plan view has its own drawing of the same things (`flat`): unlit fills in the floor overview's `--plan-*`
 * colours, with the walls cut. The caller shows either `flat` or the lit `room` + `slope`.
 */
import * as THREE from "three";
import type { Ceiling, Fixture, FloorPlan, Opening, PlanRoom, Rect, Wall } from "../../shared/plan.ts";
import { ceilingAt, flatCeilingStart, yAtHeight } from "./geometry.ts";
import { canvas2d, LINE, shared } from "./kinds/common.ts";

export { disposeGroup } from "./kinds/common.ts";

/* ----------------------------------------------------------------------------------------------------------------
 * Ceiling height: geometry.ts (ceilingAt, flatCeilingStart, yAtHeight) plus the bare roof line for gable walls.
 * -------------------------------------------------------------------------------------------------------------- */

/** Roof height at y (no flat cap, not clamped at the eaves): gable walls go up to it. Flat ceiling: the ceiling. */
function roofAt(c: Ceiling, y: number): number {
  if (c.type === "flat") return c.h;
  const k = Math.tan((c.pitchDeg * Math.PI) / 180);
  return Math.min(c.northKneewallH + k * (y - c.northEaveY), c.southKneewallH + k * (c.southEaveY - y));
}

/** The y values where the ceiling profile bends: where the flat ceiling starts on each side, and the ridge. */
function ceilingBreaks(c: Ceiling): number[] {
  if (c.type === "flat") return [];
  const k = Math.tan((c.pitchDeg * Math.PI) / 180);
  const flat = flatCeilingStart(c);
  const ridge = (c.southKneewallH - c.northKneewallH + k * (c.southEaveY + c.northEaveY)) / (2 * k);
  return flat ? [c.northEaveY, flat.north, flat.south, c.southEaveY, ridge] : [ridge];
}

/* ----------------------------------------------------------------------------------------------------------------
 * Materials and textures
 * -------------------------------------------------------------------------------------------------------------- */

let parquetTex: THREE.Texture | null | undefined;
let tileTex: THREE.Texture | null | undefined;

/** Strip parquet like the photos: narrow honey-coloured strips of random length, 1 texture = 1 m. */
function parquetTexture(): THREE.Texture | null {
  if (parquetTex !== undefined) return parquetTex;
  const N = 1024;
  const cx = canvas2d(N, N);
  if (!cx) return (parquetTex = null);
  const x = cx.x;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const SW = N / 20;
  const cols = [[166, 114, 50], [160, 108, 45], [172, 120, 56], [155, 103, 42], [178, 127, 62], [163, 111, 48]];
  for (let i = 0; i < 20; i++) {
    let y = -rnd() * N * 0.5;
    while (y < N) {
      const L = N * (0.22 + rnd() * 0.45);
      const cc = cols[Math.floor(rnd() * cols.length)];
      const k = 0.95 + rnd() * 0.1;
      const col = cc.map((v) => Math.min(255, Math.round(v * k)));
      const gs = [0, 1, 2].map(() => [rnd() * (SW - 8) + 4, rnd() * 6 - 3, rnd() * 6 - 3, rnd() * 4 - 2]);
      const draw = (yy: number) => {
        x.fillStyle = `rgb(${col.join(",")})`;
        x.fillRect(i * SW, yy, SW, L);
        x.strokeStyle = "rgba(120,70,20,0.10)";
        x.lineWidth = 1;
        for (const [o, a1, a2, a3] of gs) {
          const gx = i * SW + o;
          x.beginPath();
          x.moveTo(gx, yy);
          x.bezierCurveTo(gx + a1, yy + L * 0.3, gx + a2, yy + L * 0.7, gx + a3, yy + L);
          x.stroke();
        }
        x.fillStyle = "rgba(90,50,15,0.45)";
        x.fillRect(i * SW, yy, SW, 2);
      };
      draw(y);
      if (y + L > N) draw(y - N);
      if (y < 0) draw(y + N);
      y += L;
    }
    x.fillStyle = "rgba(90,50,15,0.35)";
    x.fillRect(i * SW, 0, 1.5, N);
  }
  const t = shared(new THREE.CanvasTexture(cx.c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return (parquetTex = t);
}

/** Grey 33 cm tiles with light joints. */
function tileTexture(): THREE.Texture | null {
  if (tileTex !== undefined) return tileTex;
  const N = 384;
  const cx = canvas2d(N, N);
  if (!cx) return (tileTex = null);
  cx.x.fillStyle = "#8f9296";
  cx.x.fillRect(0, 0, N, N);
  cx.x.fillStyle = "#c4c6c8";
  for (let i = 0; i < 3; i++) {
    cx.x.fillRect(i * 128, 0, 3, N);
    cx.x.fillRect(0, i * 128, N, 3);
  }
  const t = shared(new THREE.CanvasTexture(cx.c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return (tileTex = t);
}

/** Colours of the flat plan drawing and the helper lines; the page's CSS tokens of the same names. */
export interface PlanColors {
  bg: string;
  muted: string;
  parquet: string;
  tile: string;
  rough: string;
  cement: string;
  wall: string;
  window: string;
  fixture: string;
}

/** The values in styles.css, for callers without a stylesheet. */
export const PLAN_COLORS: Record<"light" | "dark", PlanColors> = {
  light: { bg: "#fafaf8", muted: "#6b6a66", parquet: "#ecdcbf", tile: "#dde5ea", rough: "#e2ddd3", cement: "#d3d1cc", wall: "#3d3a34", window: "#9fd0f2", fixture: "#6b6a66" },
  dark: { bg: "#1a1917", muted: "#a09e98", parquet: "#4b4030", tile: "#39434b", rough: "#403c35", cement: "#383734", wall: "#d4d1c9", window: "#4f9fd6", fixture: "#a09e98" },
};

/** Unlit materials of the flat plan drawing. */
function flatMaterials(c: PlanColors) {
  const fill = (color: THREE.ColorRepresentation, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
  // Neighbouring rooms: mostly background. Mixed rather than see-through, so overlapping rectangles don't add up.
  const faint = (color: string) => fill(new THREE.Color(c.bg).lerp(new THREE.Color(color), 0.35));
  const finishes = <T>(f: (color: string) => T) => ({ parquet: f(c.parquet), tile: f(c.tile), rough: f(c.rough), cement: f(c.cement) });
  return {
    floor: finishes((v) => fill(v)),
    faint: finishes(faint),
    slope: fill(c.wall, 0.05),
    wall: fill(c.wall),
    window: fill(c.window),
    fixture: fill(c.fixture, 0.22),
    wallLine: new THREE.LineBasicMaterial({ color: c.wall }),
    arc: new THREE.LineBasicMaterial({ color: c.wall, transparent: true, opacity: 0.7 }),
    fixtureLine: new THREE.LineBasicMaterial({ color: c.fixture, transparent: true, opacity: 0.6 }),
    fixtureDash: new THREE.LineDashedMaterial({ color: c.fixture, transparent: true, opacity: 0.6, dashSize: 0.07, gapSize: 0.05 }),
  };
}

/** Heights of the flat drawing's layers (m). Furniture stands on 0.002 and its floor plates lie just above that. */
const FLAT_Z = { floor: 0, slope: 0.001, fixture: 0.002, line: 0.003, wall: 0.012, window: 0.013, windowLine: 0.014 };

function materials(c: PlanColors) {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const parquet = parquetTexture();
  const tile = tileTexture();
  return {
    wall: std({ color: 0xf2f0ea, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x2c2a25 }),
    gable: std({ color: 0xf3efe8, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x2c2a25 }),
    parquet: std(parquet ? { color: 0xffffff, roughness: 0.55, map: parquet } : { color: 0xc29e74, roughness: 0.85 }),
    tile: std(tile ? { color: 0xffffff, roughness: 0.6, map: tile } : { color: 0x8f9296, roughness: 0.6 }),
    rough: std({ color: 0xb8b5ad, roughness: 1 }),
    cement: std({ color: 0xa9a69e, roughness: 1 }),
    out: std({ color: 0xc9c8c2, roughness: 1 }),
    glass: std({ color: 0x9fd3ef, transparent: true, opacity: 0.4, side: THREE.DoubleSide }),
    ceil: std({ color: 0xfbf8f1, roughness: 1, side: THREE.DoubleSide, emissive: 0x55534d }),
    post: std({ color: 0xb5662c, roughness: 0.6 }),
    wood: std({ color: 0xa8733c, roughness: 0.6 }),
    door: std({ color: 0xf7f6f2, roughness: 0.6 }),
    chim: std({ color: 0xd9d4cb, roughness: 1 }),
    step: std({ color: 0x8a5a3c, roughness: 0.8 }),
    voidm: std({ color: 0x3a3936, roughness: 1 }),
    rail: std({ color: 0x9a9a9a, metalness: 0.6, roughness: 0.4 }),
    radiator: std({ color: 0xf4f4f0, roughness: 0.6 }),
    shelfBack: std({ color: 0xe6e2d8, roughness: 1 }),
    light: std({ color: 0xffffff, emissive: 0xfff2dd, emissiveIntensity: 0.6 }),
    rod: std({ color: 0x2a2a2a, metalness: 0.5 }),
    slope: new THREE.MeshBasicMaterial({ color: 0x6b5a00, transparent: true, opacity: 0.1, depthWrite: false }),
    skyFloor: new THREE.MeshBasicMaterial({ color: 0x9fd3ef, transparent: true, opacity: 0.25, depthWrite: false }),
    arc: new THREE.LineDashedMaterial({ color: 0x444444, dashSize: 0.07, gapSize: 0.05 }),
    contour: new THREE.LineDashedMaterial({ color: c.muted, dashSize: 0.12, gapSize: 0.07 }),
    dim: new THREE.LineBasicMaterial({ color: c.muted }),
    fins: new THREE.LineBasicMaterial({ color: 0x999990, transparent: true, opacity: 0.6 }),
  };
}

/* ----------------------------------------------------------------------------------------------------------------
 * Primitive helpers (plan coordinates)
 * -------------------------------------------------------------------------------------------------------------- */

const MX = new THREE.Matrix4();

/** A cross-section `pts` in (y, z) extruded along x from x0 to x1. */
function prism(x0: number, x1: number, pts: number[][], mat: THREE.Material, grp: THREE.Group, edges = true): THREE.Mesh {
  const sh = new THREE.Shape();
  pts.forEach((p, i) => (i ? sh.lineTo(-p[0], p[1]) : sh.moveTo(-p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: x1 - x0, bevelEnabled: false });
  MX.set(0, 0, 1, x0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);
  g.applyMatrix4(MX);
  const m = new THREE.Mesh(g, mat);
  grp.add(m);
  if (edges) grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), LINE));
  return m;
}

/** The y samples from y0 to y1 including the profile breaks in between. */
function samplesY(y0: number, y1: number, brk: number[]): number[] {
  return [y0, ...brk.filter((b) => b > y0 + 1e-3 && b < y1 - 1e-3).sort((a, b) => a - b), y1];
}

/** A block over [x0,x1]×[y0,y1] from z0 up to top(y). */
function block(x0: number, y0: number, x1: number, y1: number, z0: number, top: (y: number) => number, brk: number[], mat: THREE.Material, grp: THREE.Group) {
  const ys = samplesY(y0, y1, brk);
  return prism(x0, x1, [[y0, z0], [y1, z0], ...ys.slice().reverse().map((y) => [y, Math.max(top(y), z0 + 0.005)])], mat, grp);
}

function box(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, mat: THREE.Material, grp: THREE.Group, edges = true): THREE.Mesh {
  const g = new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0);
  g.translate((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
  const m = new THREE.Mesh(g, mat);
  grp.add(m);
  if (edges) grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), LINE));
  return m;
}

/** A polyline through plan points [x, y, z?] (z defaults to just above the floor). */
function line(pts: number[][], mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial, grp: THREE.Group): THREE.Line {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], p[2] ?? 0.02, p[1])));
  const l = new THREE.Line(g, mat);
  if (mat instanceof THREE.LineDashedMaterial) l.computeLineDistances();
  grp.add(l);
  return l;
}

/** A flat rectangle at height z. */
function quad(r: Rect, z: number, mat: THREE.Material, grp: THREE.Group): THREE.Mesh {
  const g = new THREE.PlaneGeometry(r[2] - r[0], r[3] - r[1]);
  g.rotateX(-Math.PI / 2);
  g.translate((r[0] + r[2]) / 2, z, (r[1] + r[3]) / 2);
  const m = new THREE.Mesh(g, mat);
  grp.add(m);
  return m;
}

const outline = (r: Rect, z: number, mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial, grp: THREE.Group) =>
  line([[r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z], [r[0], r[1], z]], mat, grp);

/** Quads under a ceiling profile over a rect, split at the breaks, `off` below it. */
function ceilingQuads(r: Rect, at: (y: number) => number, brk: number[], off: number, mat: THREE.Material, grp: THREE.Group) {
  const ys = samplesY(r[1], r[3], brk);
  for (let i = 0; i < ys.length - 1; i++) {
    const a = ys[i];
    const b = ys[i + 1];
    const za = at(a) - off;
    const zb = at(b) - off;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([r[0], za, a, r[2], za, a, r[2], zb, b, r[0], za, a, r[2], zb, b, r[0], zb, b], 3));
    g.computeVertexNormals();
    grp.add(new THREE.Mesh(g, mat));
  }
}

const inter = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const grow = (r: Rect, m: number): Rect => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];
const bboxOf = (rs: Rect[]): Rect => [
  Math.min(...rs.map((r) => r[0])),
  Math.min(...rs.map((r) => r[1])),
  Math.max(...rs.map((r) => r[2])),
  Math.max(...rs.map((r) => r[3])),
];
const clip = (r: Rect, c: Rect): Rect | null => {
  const o: Rect = [Math.max(r[0], c[0]), Math.max(r[1], c[1]), Math.min(r[2], c[2]), Math.min(r[3], c[3])];
  return o[2] - o[0] > 1e-3 && o[3] - o[1] > 1e-3 ? o : null;
};

/* ----------------------------------------------------------------------------------------------------------------
 * Public API
 * -------------------------------------------------------------------------------------------------------------- */

export interface RoomMeshOptions {
  /** Key of the room to show; others become dim floor around it. Null/undefined = the whole floor. */
  focus?: string | null;
  /** Ids of doors drawn shut (no swing arc). */
  closedDoors?: readonly string[];
  /** Headroom contour heights; default 1.8, 2.0, 2.2 m. */
  contours?: readonly number[];
  /** Dark page background: neighbouring floors go dark, so they don't glare. */
  dark?: boolean;
  /** Colours of the flat drawing and the helper lines; default {@link PLAN_COLORS} for `dark`. */
  colors?: PlanColors;
}

export type RoomLabelLayer = "dim" | "contour" | "note" | "room";

export interface RoomLabel {
  layer: RoomLabelLayer;
  text: string;
  /** World position of the label's centre. */
  at: THREE.Vector3;
  /** Small labels a UI may hide when zoomed out. */
  minor?: boolean;
  /** Runs along a vertical line: turned 90° when seen from above. */
  turned?: boolean;
  roomKey?: string;
}

export interface RoomMeshes {
  /** Floors, walls, openings, doors, fixtures. */
  room: THREE.Group;
  /** The same seen from above as a flat drawing, instead of `room` and `slope` in plan view. */
  flat: THREE.Group;
  /** The ceiling, skylight glass and ceiling lights (for walk mode or an optional 3D ceiling). */
  ceiling: THREE.Group;
  /** Shading of the floor under the slope. */
  slope: THREE.Group;
  /** Dashed headroom lines. */
  contours: THREE.Group;
  /** Outside dimension lines. */
  dims: THREE.Group;
  /** Only the total width and depth, close to the walls, with their labels: instead of `dims` on small screens. */
  compactDims: THREE.Group;
  compactLabels: RoomLabel[];
  /** The wall groups (inside `room`), with `userData.normal` in the room view; see {@link cutAwayWalls}. */
  walls: THREE.Group[];
  labels: RoomLabel[];
  /** Plan bounds `[x0, y0, x1, y1]` of what is shown (focus room or whole floor). */
  bounds: Rect;
}

const v3 = (x: number, y: number, z = 0.03) => new THREE.Vector3(x, z, y);

export function buildRoomMeshes(plan: FloorPlan, opts: RoomMeshOptions = {}): RoomMeshes {
  const colors = opts.colors ?? PLAN_COLORS[opts.dark ? "dark" : "light"];
  const M = materials(colors);
  const F = flatMaterials(colors);
  if (opts.dark) M.out.color.set(0x3f3d38);
  const room = new THREE.Group();
  const flat = new THREE.Group();
  const ceiling = new THREE.Group();
  const slope = new THREE.Group();
  const contours = new THREE.Group();
  const dims = new THREE.Group();
  const compactDims = new THREE.Group();
  room.name = "room";
  flat.name = "flat";
  ceiling.name = "ceiling";
  slope.name = "slope";
  contours.name = "contours";
  dims.name = "dims";
  compactDims.name = "compactDims";
  const labels: RoomLabel[] = [];
  const walls: THREE.Group[] = [];
  const closed = new Set(opts.closedDoors ?? []);

  const focusRoom = opts.focus ? plan.rooms.find((r) => r.key === opts.focus) : undefined;
  const shown: PlanRoom[] = focusRoom ? [focusRoom] : plan.rooms;
  const allRects = plan.rooms.flatMap((r) => r.rects);
  const bounds = bboxOf(shown.length ? shown.flatMap((r) => r.rects) : allRects.length ? allRects : [[0, 0, 1, 1]]);
  /** What gets built: the focus room's box plus a margin, or everything. */
  const area: Rect | null = focusRoom ? grow(bounds, 0.15) : null;
  const near: Rect | null = focusRoom ? grow(bounds, 1.2) : null;

  const ceilOf = (r: PlanRoom | undefined): Ceiling => r?.ceiling ?? plan.ceiling;
  const roomsTouching = (rect: Rect) => plan.rooms.filter((r) => r.rects.some((q) => inter(grow(q, 0.2), rect)));
  /** Ceiling (or roof) profile over a rect: the highest of the touching rooms' ceilings. */
  const profileFor = (rect: Rect, roof: boolean) => {
    const cs = [...new Set([plan.ceiling, ...roomsTouching(rect).map((r) => r.ceiling).filter((c): c is Ceiling => !!c)])];
    const at = (y: number) => Math.max(...cs.map((c) => (roof ? roofAt(c, y) : ceilingAt(c, 0, y))));
    const brk = cs.flatMap((c) => (roof ? ceilingBreaks(c).slice(-1) : ceilingBreaks(c)));
    return { at, brk };
  };

  /* ---- floors ---- */
  for (const R of plan.rooms) {
    const own = !focusRoom || R === focusRoom;
    for (const r0 of R.rects) {
      const r = own ? r0 : near ? clip(r0, near) : r0;
      if (!r) continue;
      const mat = own ? M[R.finish] : M.out;
      quad(r, own ? FLAT_Z.floor : -0.005, (own ? F.floor : F.faint)[R.finish], flat);
      const m = box(r[0], r[1], r[2], r[3], -0.04, own ? 0 : -0.005, mat, room, false);
      if (own) {
        // UV in metres, strips along x (as in the artifact).
        const P = m.geometry.attributes.position;
        const U = m.geometry.attributes.uv;
        for (let k = 0; k < P.count; k++) U.setXY(k, P.getZ(k), P.getX(k));
        U.needsUpdate = true;
      }
    }
  }
  if (!focusRoom && allRects.length) {
    // The slab under the whole floor, with the stair holes left open.
    const holes = plan.fixtures.filter((f) => f.kind === "stairhole").map((f) => f.rect);
    const all = bboxOf([...allRects, ...plan.walls.map((w) => w.rect)]);
    for (const piece of subtract(all, holes)) box(piece[0], piece[1], piece[2], piece[3], -0.27, -0.045, M.out, room, false);
  }

  /* ---- walls ---- */
  for (const w of plan.walls) buildWall(w);

  function buildWall(w: Wall) {
    let rect: Rect = w.rect;
    const alongX = rect[2] - rect[0] >= rect[3] - rect[1];
    if (area) {
      if (!inter(rect, area)) return;
      const c = alongX ? ([area[0], rect[1], area[2], rect[3]] as Rect) : ([rect[0], area[1], rect[2], area[3]] as Rect);
      const cl = clip(rect, c);
      if (!cl) return;
      rect = cl;
    }
    const [x0, y0, x1, y1] = rect;
    const gable = w.kind === "gable";
    const { at: top, brk } = profileFor(rect, gable);
    const mat = gable ? M.gable : M.wall;
    const a0 = alongX ? x0 : y0;
    const a1 = alongX ? x1 : y1;
    const g = new THREE.Group();
    const wc = [(x0 + x1) / 2, (y0 + y1) / 2];
    // In the room view, the wall's outward normal (away from the room's centre) lets the scene hide walls that
    // stand between the camera and the room, like the artifact's cut-away.
    const normal = focusRoom ? outwardNormal(focusRoom, rect, alongX) : null;
    g.userData = { wallId: w.id, center: wc, normal };
    walls.push(g);
    const part = (a: number, b: number): Rect => (alongX ? [a, y0, b, y1] : [x0, a, x1, b]);
    const seg = (a: number, b: number, z0: number, tp: (y: number) => number) => {
      if (b - a < 1e-3) return;
      const r = part(a, b);
      block(r[0], r[1], r[2], r[3], z0, tp, brk, mat, g);
    };
    /** A full-height piece of wall; the flat drawing only has these, so doors are gaps in it. */
    const solid = (a: number, b: number) => {
      seg(a, b, 0, top);
      if (b - a >= 1e-3) quad(part(a, b), FLAT_Z.wall, F.wall, flat);
    };
    let cur = a0;
    const ops = w.openings
      .filter((o) => o.to > a0 + 1e-3 && o.from < a1 - 1e-3)
      .slice()
      .sort((p, q) => p.from - q.from);
    for (const o of ops) {
      const from = Math.max(o.from, a0);
      const to = Math.min(o.to, a1);
      if (from > cur) solid(cur, from);
      if (o.kind === "window") {
        quad(part(from, to), FLAT_Z.window, F.window, flat);
        outline(part(from, to), FLAT_Z.windowLine, F.wallLine, flat);
      }
      const sill = o.kind === "window" ? o.sill : 0;
      const lintel = o.kind === "window" ? o.top : o.height;
      const glass = (z0: number) => {
        const r = alongX ? [from, y0 + 0.04, to, y1 - 0.04] : [x0 + 0.04, from, x1 - 0.04, to];
        box(r[0], r[1], r[2], r[3], z0, lintel, M.glass, g, false);
      };
      if (sill > 0) {
        seg(from, to, 0, () => sill);
        glass(sill);
      } else if (gable) glass(0); // doors in gable walls are glass doors (balcony)
      if (o.kind === "door" && o.from >= a0 - 1e-3 && o.to <= a1 + 1e-3) door(o, alongX, rect, g);
      seg(from, to, lintel, (y) => Math.max(top(y), lintel + 0.005));
      cur = Math.max(cur, to);
    }
    if (cur < a1) solid(cur, a1);
    room.add(g);
  }

  /**
   * The wall's outward normal for the room view: away from the side where the room is (sampled just beyond both
   * faces along the wall), or away from the room's centre when that doesn't decide it.
   */
  function outwardNormal(R: PlanRoom, [x0, y0, x1, y1]: Rect, alongX: boolean): number[] {
    const inside = (x: number, y: number) => R.rects.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]);
    let plus = 0;
    let minus = 0;
    for (let i = 1; i <= 9; i++) {
      const t = i / 10;
      if (alongX) {
        const x = x0 + (x1 - x0) * t;
        if (inside(x, y1 + 0.15)) plus++;
        if (inside(x, y0 - 0.15)) minus++;
      } else {
        const y = y0 + (y1 - y0) * t;
        if (inside(x1 + 0.15, y)) plus++;
        if (inside(x0 - 0.15, y)) minus++;
      }
    }
    // The room is on the + side → the wall's outside faces −.
    const s = plus !== minus ? (plus > minus ? -1 : 1) : alongX ? ((y0 + y1) / 2 < (bounds[1] + bounds[3]) / 2 ? -1 : 1) : (x0 + x1) / 2 < (bounds[0] + bounds[2]) / 2 ? -1 : 1;
    return alongX ? [0, s] : [s, 0];
  }

  function door(o: Extract<Opening, { kind: "door" }>, alongX: boolean, [x0, y0, x1, y1]: Rect, wallGroup: THREE.Group) {
    const w = o.to - o.from;
    const hA = o.hinge === "start" ? o.from : o.to;
    const dir = o.hinge === "start" ? 1 : -1;
    const sw = o.swing;
    const face = alongX ? (sw > 0 ? y1 : y0) : sw > 0 ? x1 : x0;
    const h = alongX ? [hA, face] : [face, hA];
    const c = alongX ? [dir, 0] : [0, dir];
    const p = alongX ? [0, sw] : [sw, 0];
    const t = 0.04;
    const L = w - 0.03;
    const leafTop = Math.max(0.1, o.height - 0.04);
    if (closed.has(o.id)) {
      const a = [h[0] - p[0] * 0.02, h[1] - p[1] * 0.02];
      const b = [h[0] + c[0] * (L + 0.02) - p[0] * (0.02 + t), h[1] + c[1] * (L + 0.02) - p[1] * (0.02 + t)];
      const r: Rect = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      box(r[0], r[1], r[2], r[3], 0.01, leafTop + 0.03, M.door, wallGroup);
      quad(r, FLAT_Z.wall, F.wall, flat);
      labels.push({ layer: "note", text: "closed", at: v3(h[0] + (c[0] * L) / 2 + p[0] * 0.15, h[1] + (c[1] * L) / 2 + p[1] * 0.15), minor: true });
      return;
    }
    const b = [h[0] + p[0] * L + c[0] * t, h[1] + p[1] * L + c[1] * t];
    const r: Rect = [Math.min(h[0], b[0]), Math.min(h[1], b[1]), Math.max(h[0], b[0]), Math.max(h[1], b[1])];
    const leaf = box(r[0], r[1], r[2], r[3], 0.01, leafTop, M.door, room);
    quad(r, FLAT_Z.line, F.wall, flat);
    leaf.userData.doorId = o.id;
    const pts: number[][] = [];
    for (let i = 0; i <= 24; i++) {
      const q = ((i / 24) * Math.PI) / 2;
      pts.push([h[0] + L * (c[0] * Math.cos(q) + p[0] * Math.sin(q)), h[1] + L * (c[1] * Math.cos(q) + p[1] * Math.sin(q)), 0.012]);
    }
    pts.push([h[0], h[1], 0.012]);
    line(pts, M.arc, room).userData.doorId = o.id;
    line(pts.map(([x, y]) => [x, y, FLAT_Z.line]), F.arc, flat);
  }

  /* ---- fixtures ---- */
  for (const f of plan.fixtures) {
    if (area && !(f.roomKey ? f.roomKey === focusRoom?.key : inter(f.rect, area))) continue;
    buildFixture(f);
    if (f.kind === "light") continue;
    if (f.kind !== "skylight") quad(f.rect, FLAT_Z.fixture, F.fixture, flat);
    outline(f.rect, FLAT_Z.line, f.kind === "skylight" || f.z0 > 0.5 ? F.fixtureDash : F.fixtureLine, flat);
  }

  function buildFixture(f: Fixture) {
    const [x0, y0, x1, y1] = f.rect;
    const { z0, z1 } = f;
    const alongX = x1 - x0 >= y1 - y0;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const prof = profileFor(f.rect, false);
    const g = new THREE.Group();
    g.userData = { fixtureId: f.id };
    room.add(g);
    const note = (text: string, at = v3(cx, cy, z1 > 2.4 ? 0.03 : z1 + 0.02)) => labels.push({ layer: "note", text, at, minor: true, roomKey: f.roomKey });
    switch (f.kind) {
      case "post":
        box(x0, y0, x1, y1, z0, z1, M.post, g);
        break;
      case "beam": {
        const t = typeof f.params.followCeiling === "number" ? f.params.followCeiling : null;
        if (t == null) {
          box(x0, y0, x1, y1, z0, z1, M.post, g);
          break;
        }
        // A rafter that runs under the sloped ceiling: top = min(z1, ceiling), bottom = top - t (z0 is ignored).
        const topAt = (y: number) => Math.min(z1, prof.at(y));
        const ys = samplesY(y0, y1, prof.brk);
        const pts = [...ys.map((y) => [y, Math.max(0, topAt(y) - t)]), ...ys.slice().reverse().map((y) => [y, topAt(y)])];
        prism(x0, x1, pts, M.post, g);
        break;
      }
      case "counter": {
        box(x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03, z0, z1 - 0.04, M.wall, g);
        box(x0, y0, x1, y1, z1 - 0.04, z1, M.wood, g);
        note(f.name);
        break;
      }
      case "radiator": {
        box(x0, y0, x1, y1, z0, z1, M.radiator, g);
        const pts: THREE.Vector3[] = [];
        const e = 0.001;
        if (alongX) {
          for (let x = x0 + 0.04; x < x1 - 0.02; x += 0.05)
            for (const y of [y0 - e, y1 + e]) pts.push(new THREE.Vector3(x, z0 + 0.03, y), new THREE.Vector3(x, z1 - 0.03, y));
        } else {
          for (let y = y0 + 0.04; y < y1 - 0.02; y += 0.05)
            for (const x of [x0 - e, x1 + e]) pts.push(new THREE.Vector3(x, z0 + 0.03, y), new THREE.Vector3(x, z1 - 0.03, y));
        }
        g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), LINE));
        break;
      }
      case "shelf": {
        // Built-in open shelf: closed base, end boards, top board, evenly spaced shelves, optional back panel.
        const base = z0 + Math.min(0.72, (z1 - z0) * 0.35);
        box(x0, y0, x1, y1, z0, base, M.wall, g);
        box(x0, y0, x1, y1, z1 - 0.02, z1, M.wall, g);
        if (alongX) {
          box(x0, y0, x0 + 0.02, y1, base, z1, M.wall, g);
          box(x1 - 0.02, y0, x1, y1, base, z1, M.wall, g);
        } else {
          box(x0, y0, x1, y0 + 0.02, base, z1, M.wall, g);
          box(x0, y1 - 0.02, x1, y1, base, z1, M.wall, g);
        }
        const n = Math.max(1, Math.round((z1 - base) / 0.36));
        for (let i = 1; i < n; i++) {
          const z = base + ((z1 - base) * i) / n;
          box(x0, y0, x1, y1, z, z + 0.02, M.wall, g, false);
        }
        const back = f.params.back;
        const bk: Record<string, Rect> = {
          n: [x0, y0, x1, y0 + 0.01],
          s: [x0, y1 - 0.01, x1, y1],
          w: [x0, y0, x0 + 0.01, y1],
          e: [x1 - 0.01, y0, x1, y1],
        };
        if (typeof back === "string" && bk[back]) {
          const r = bk[back];
          box(r[0], r[1], r[2], r[3], base, z1 - 0.02, M.shelfBack, g, false);
        }
        note(f.name);
        break;
      }
      case "chimney":
        box(x0, y0, x1, y1, z0, z1, M.chim, g);
        break;
      case "stairhole": {
        const len = alongX ? x1 - x0 : y1 - y0;
        const rise = typeof f.params.rise === "number" ? f.params.rise : 0.19;
        const n = typeof f.params.steps === "number" ? Math.max(1, Math.round(f.params.steps)) : Math.max(3, Math.round(len / 0.268));
        const down = f.params.down === -1 ? -1 : 1;
        const run = len / n;
        for (let i = 0; i < n; i++) {
          const k = down > 0 ? i : n - 1 - i;
          const zt = -(i + 1) * rise;
          if (alongX) box(x0 + k * run, y0 + 0.02, x0 + (k + 1) * run, y1 - 0.02, zt - 0.04, zt, M.step, g);
          else box(x0 + 0.02, y0 + k * run, x1 - 0.02, y0 + (k + 1) * run, zt - 0.04, zt, M.step, g);
        }
        box(x0, y0, x1, y1, -(n + 1) * rise - 0.05, -(n + 1) * rise, M.voidm, g, false);
        note(f.name);
        break;
      }
      case "railing": {
        const top = Math.max(0.3, z1);
        const hr = 0.03;
        const r: Rect = alongX ? [x0, cy - hr, x1, cy + hr] : [cx - hr, y0, cx + hr, y1];
        box(r[0], r[1], r[2], r[3], top - 0.05, top, M.wood, g, false);
        for (const hh of [0.3, 0.55, 0.8].map((v) => (v * top) / 1.02)) {
          const q: Rect = alongX ? [x0, cy - 0.008, x1, cy + 0.008] : [cx - 0.008, y0, cx + 0.008, y1];
          box(q[0], q[1], q[2], q[3], z0 + hh, z0 + hh + 0.012, M.rail, g, false);
        }
        const len = alongX ? x1 - x0 : y1 - y0;
        const stepLen = len > 4 ? 1.25 : 1;
        for (let s = 0; s <= len + 0.01; s += stepLen) {
          const a = (alongX ? x0 : y0) + Math.min(s, len);
          if (alongX) box(a - 0.02, cy - 0.02, a + 0.02, cy + 0.02, z0, top - 0.05, M.rail, g, false);
          else box(cx - 0.02, a - 0.02, cx + 0.02, a + 0.02, z0, top - 0.05, M.rail, g, false);
        }
        break;
      }
      case "skylight": {
        ceilingQuads(f.rect, prof.at, prof.brk, 0.01, M.glass, ceiling);
        const q = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
        q.rotateX(-Math.PI / 2);
        q.translate(cx, 0.006, cy);
        g.add(new THREE.Mesh(q, M.skyFloor));
        note("skylight above", v3(cx, cy));
        break;
      }
      case "light": {
        const r = Math.max(0.05, Math.min(x1 - x0, y1 - y0) / 2);
        const q = new THREE.CylinderGeometry(r * 0.9, r, 0.07, 24);
        q.translate(cx, prof.at(cy) - 0.035, cy);
        const m = new THREE.Mesh(q, M.light);
        m.userData.fixtureId = f.id;
        ceiling.add(m);
        break;
      }
      case "curtain":
        curtain(f, g, alongX);
        note(f.name, v3(cx, cy));
        break;
      default:
        box(x0, y0, x1, y1, z0, z1, M.wall, g);
        note(f.name);
    }
  }

  /** A wavy curtain along the rect's long axis from z0 to z1, bunched at the start when open, with its rod. */
  function curtain(f: Fixture, g: THREE.Group, alongX: boolean) {
    const [x0, y0, x1, y1] = f.rect;
    const open = f.params.state === "open";
    const color = typeof f.params.color === "string" && /^#[0-9a-f]{6}$/i.test(f.params.color) ? f.params.color : "#cfc6b5";
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.96 });
    const s0 = alongX ? x0 : y0;
    const s1full = alongX ? x1 : y1;
    const mid = alongX ? (y0 + y1) / 2 : (x0 + x1) / 2;
    const s1 = open ? Math.min(s1full, s0 + 0.32) : s1full;
    const amp = open ? 0.06 : 0.03;
    const fr = open ? 70 : 38;
    const bot = f.z0 + 0.02;
    const top = f.z1 - 0.02;
    const ss: number[] = [];
    for (let s = s0; s < s1; s += 0.02) ss.push(s);
    ss.push(s1);
    const pos: number[] = [];
    const P = (s: number, z: number) => {
      const c = mid + amp * Math.sin((s - s0) * fr);
      return alongX ? [s, z, c] : [c, z, s];
    };
    for (let i = 0; i < ss.length - 1; i++) {
      const a = ss[i];
      const b = ss[i + 1];
      if (b - a < 1e-4) continue;
      pos.push(...P(a, bot), ...P(b, bot), ...P(b, top), ...P(a, bot), ...P(b, top), ...P(a, top));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat));
    const len = s1full - s0;
    const rod = new THREE.CylinderGeometry(0.01, 0.01, len, 8);
    if (alongX) rod.rotateZ(Math.PI / 2);
    else rod.rotateX(Math.PI / 2);
    rod.translate(alongX ? (s0 + s1full) / 2 : mid, f.z1, alongX ? mid : (s0 + s1full) / 2);
    g.add(new THREE.Mesh(rod, M.rod));
  }

  /* ---- ceiling, slope shading, headroom contours ---- */
  const contourHs = opts.contours ?? [1.8, 2.0, 2.2];
  /** One label per height and slope side: at the east end of the easternmost line. */
  const contourLabels = new Map<string, RoomLabel & { x: number }>();
  for (const R of shown) {
    const c = ceilOf(R);
    const at = (y: number) => ceilingAt(c, 0, y);
    const brk = ceilingBreaks(c);
    for (const r of R.rects) ceilingQuads(r, at, brk, 0, M.ceil, ceiling);
    if (c.type === "flat") continue;
    const start = flatCeilingStart(c);
    if (!start) continue;
    for (const r of R.rects) {
      for (const [a, b] of [[r[1], Math.min(r[3], start.north)], [Math.max(r[1], start.south), r[3]]]) {
        if (b - a < 0.01) continue;
        quad([r[0], a, r[2], b], 0.004, M.slope, slope);
        quad([r[0], a, r[2], b], FLAT_Z.slope, F.slope, flat);
      }
    }
    for (const h of contourHs) {
      if (h >= c.flatH) continue;
      const ys = yAtHeight(c, h);
      for (const [side, y] of [["n", ys.north], ["s", ys.south]] as const) {
        if (y == null) continue;
        const hit = R.rects.filter((r) => y > r[1] + 0.02 && y < r[3] - 0.02);
        if (!hit.length) continue;
        for (const r of hit) line([[r[0], y, 0.008], [r[2], y, 0.008]], M.contour, contours);
        const right = hit.reduce((a, b) => (b[2] > a[2] ? b : a));
        const key = `${h}${side}`;
        const prev = contourLabels.get(key);
        if (prev && prev.x >= right[2]) continue;
        contourLabels.set(key, {
          layer: "contour",
          text: `ceiling ${h.toFixed(2)} m`,
          at: v3(right[2] - 0.65, side === "n" ? y - 0.1 : y + 0.1),
          roomKey: R.key,
          x: right[2],
        });
      }
    }
  }
  for (const { x: _x, ...l } of contourLabels.values()) labels.push(l);

  /* ---- outside dimension lines ---- */
  const dimLine = (x0: number, y0: number, x1: number, y1: number, grp: THREE.Group) => {
    line([[x0, y0], [x1, y1]], M.dim, grp);
    const ex = y0 === y1 ? [0, 0.07] : [0.07, 0];
    for (const q of [[x0, y0], [x1, y1]]) line([[q[0] - ex[0], q[1] - ex[1]], [q[0] + ex[0], q[1] + ex[1]]], M.dim, grp);
  };
  const dim = (x0: number, y0: number, x1: number, y1: number, txt: string, minor = false) => {
    dimLine(x0, y0, x1, y1, dims);
    labels.push({ layer: "dim", text: txt, at: v3((x0 + x1) / 2, (y0 + y1) / 2), minor });
  };
  const compactLabels: RoomLabel[] = [];
  {
    const rects = shown.flatMap((r) => r.rects);
    if (rects.length) {
      const [X0, Y0, X1, Y1] = bounds;
      const xs = [...new Set(rects.flatMap((r) => [r[0], r[2]]).map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
      const ys = [...new Set(rects.flatMap((r) => [r[1], r[3]]).map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
      const outX = focusRoom ? 0.5 : 0.9;
      // Chains of the room's own steps only in the room view; the whole floor gets its overall size.
      if (focusRoom && xs.length > 2) for (let i = 0; i < xs.length - 1; i++) dim(xs[i], Y0 - outX, xs[i + 1], Y0 - outX, (xs[i + 1] - xs[i]).toFixed(2), true);
      dim(X0, Y0 - outX - 0.35, X1, Y0 - outX - 0.35, (X1 - X0).toFixed(2));
      if (focusRoom && ys.length > 2) for (let i = 0; i < ys.length - 1; i++) dim(X1 + outX - 0.05, ys[i], X1 + outX - 0.05, ys[i + 1], (ys[i + 1] - ys[i]).toFixed(2), true);
      // Far enough out that its label clears the chain's labels (they are wider than tall).
      dim(X1 + outX + 0.45, Y0, X1 + outX + 0.45, Y1, (Y1 - Y0).toFixed(2));
      // Small screens: both totals just outside the walls (COMPACT_MARGINS in scene/viewLayout.ts leaves room for them).
      const [cy, cx] = [Y0 - 0.5, X1 + 0.45];
      dimLine(X0, cy, X1, cy, compactDims);
      dimLine(cx, Y0, cx, Y1, compactDims);
      compactLabels.push(
        { layer: "dim", text: (X1 - X0).toFixed(2), at: v3((X0 + X1) / 2, cy) },
        { layer: "dim", text: (Y1 - Y0).toFixed(2), at: v3(cx, (Y0 + Y1) / 2), turned: true },
      );
    }
  }

  /* ---- room labels ---- */
  for (const R of shown) {
    const big = R.rects.reduce((a, b) => ((b[2] - b[0]) * (b[3] - b[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? b : a));
    labels.push({ layer: "room", text: R.label ?? R.key, at: v3((big[0] + big[2]) / 2, (big[1] + big[3]) / 2, 0.05), roomKey: R.key });
  }

  return { room, flat, ceiling, slope, contours, dims, compactDims, compactLabels, walls, labels, bounds };
}

/**
 * Hides the walls whose outward side faces the camera (room view, orbit mode), so the room stays visible.
 * Pass `null` to show every wall again (plan and walk modes).
 */
export function cutAwayWalls(walls: readonly THREE.Object3D[], camera: THREE.Vector3 | null): void {
  for (const w of walls) {
    const n = w.userData.normal as number[] | null | undefined;
    const c = w.userData.center as number[] | undefined;
    w.visible = !camera || !n || !c || (camera.x - c[0]) * n[0] + (camera.z - c[1]) * n[1] <= 0.3;
  }
}

/** Pieces of `r` not covered by any of `holes` (axis-aligned rectangles). */
function subtract(r: Rect, holes: Rect[]): Rect[] {
  let parts: Rect[] = [r];
  for (const h of holes) {
    const next: Rect[] = [];
    for (const p of parts) {
      if (!inter(p, h)) {
        next.push(p);
        continue;
      }
      const cand: Rect[] = [
        [p[0], p[1], p[2], h[1]],
        [p[0], h[3], p[2], p[3]],
        [p[0], Math.max(p[1], h[1]), h[0], Math.min(p[3], h[3])],
        [h[2], Math.max(p[1], h[1]), p[2], Math.min(p[3], h[3])],
      ];
      for (const c of cand) if (c[2] - c[0] > 1e-3 && c[3] - c[1] > 1e-3) next.push(c);
    }
    parts = next;
  }
  return parts;
}

/**
 * Lights matching the artifacts' look. three r155+ dropped the legacy light units (intensities no longer get the
 * implicit π), so the artifact's values are scaled by π.
 */
export function createPlannerLights(): THREE.Group {
  const g = new THREE.Group();
  g.name = "lights";
  g.add(new THREE.HemisphereLight(0xffffff, 0x8a8778, 0.7 * Math.PI));
  const sun = new THREE.DirectionalLight(0xffffff, 0.5 * Math.PI);
  sun.position.set(8, 12, -3);
  g.add(sun);
  g.add(new THREE.AmbientLight(0xffffff, 0.25 * Math.PI));
  return g;
}
