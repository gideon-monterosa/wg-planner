/**
 * Furniture meshes. `buildPiece` turns a placement into a three.js group, ported from the Zimmer 1 artifact's
 * `mkMesh` + `buildFurn`: same shapes and proportions, a red ("bad") or orange ("mid") glow and floor plate
 * for warnings, and an optional yellow selection plate.
 *
 * The group is placed in world coordinates: plan (x, y) → world (x, z), rotated by -rot around world y, with its
 * bottom at `opts.baseZ` (default {@link defaultBaseZ}). Every object in it has `userData.placementId = p.id`.
 */
import * as THREE from "three";
import { FURNITURE_KINDS, type FurnitureKind, type Placement, WALL_KINDS } from "../../../shared/plan.ts";
import { WZ } from "../catalog.ts";
import { buildBed, buildPapp } from "./beds.ts";
import { type BuildPieceOptions, type KindBuilder, PieceBuilder, shared } from "./common.ts";
import { buildDecor, buildPlant, buildTablePlant } from "./decor.ts";
import { buildLamp, buildNessino, buildWallLamp } from "./lamps.ts";
import { buildSpeaker, buildTopTv, buildTv, buildWallTv } from "./media.ts";
import { buildParts } from "./parts.ts";
import { buildPipe } from "./pipe.ts";
import { buildPipeRail } from "./rails.ts";
import { buildBeanbag, buildChair, buildPouf, buildSofa } from "./seating.ts";
import { buildBox, buildClothesRail, buildShelf, buildWardrobe } from "./storage.ts";
import { buildDesk, buildRoundTable, buildTable } from "./tables.ts";
import { buildTeddy } from "./teddy.ts";
import { buildFloorMirror, buildFrame, buildWallBox, buildWallShelves } from "./wall.ts";

export type { BuildPieceOptions, Highlight, RailEnd, RailEndsProvider } from "./common.ts";
export { disposeGroup } from "./common.ts";
export { fallbackRailEnds } from "./rails.ts";
export { PIPE_MODULES, pipeModules } from "./pipe.ts";
export { teddyCfg } from "./teddy.ts";
export { parseParts } from "./parts.ts";

/** The builder per kind. Kinds without their own look (nightstand, dresser, box, rug) are boxes. */
export const KIND_BUILDERS: Record<FurnitureKind, KindBuilder> = {
  bed: buildBed,
  nightstand: buildBox,
  wardrobe: buildWardrobe,
  rail: buildClothesRail,
  dresser: buildBox,
  shelf: buildShelf,
  box: buildBox,
  sofa: buildSofa,
  beanbag: buildBeanbag,
  pouf: buildPouf,
  chair: buildChair,
  table: buildTable,
  rtable: buildRoundTable,
  desk: buildDesk,
  tv: buildTv,
  tvunit: buildTv,
  wtv: buildWallTv,
  ttv: buildTopTv,
  speaker: buildSpeaker,
  lamp: buildLamp,
  tlamp: buildLamp,
  wlamp: buildWallLamp,
  plant: buildPlant,
  tplant: buildTablePlant,
  tdecor: buildDecor,
  mirror: buildFloorMirror,
  rug: buildBox,
  wrail: buildPipeRail,
  wrail2: buildPipeRail,
  crail: buildPipeRail,
  wshelf: buildWallBox,
  wshelves: buildWallShelves,
  wcab: buildWallBox,
  wart: buildFrame,
  wmirror: buildFrame,
  pipe: buildPipe,
  parts: buildParts,
};

/** Styles win over the kind, as in the artifact (a Teddy is a sofa, a Pappbett a bed, a Nessino a table lamp). */
const STYLE_BUILDERS: Record<string, KindBuilder> = { teddy: buildTeddy, papp: buildPapp, nessino: buildNessino };

/** The bottom height when nothing else is known: wall pieces at `p.z` or their default height, the rest at 0. */
export function defaultBaseZ(p: Pick<Placement, "kind" | "z">): number {
  if (WALL_KINDS.includes(p.kind)) return p.z ?? WZ[p.kind] ?? 0;
  return 0;
}

const SELECT_MAT = shared(new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: 0.45, depthWrite: false }));
const WARN_MAT = {
  bad: shared(new THREE.MeshBasicMaterial({ color: 0xd00000, transparent: true, opacity: 0.55, depthWrite: false })),
  mid: shared(new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.55, depthWrite: false })),
};

export function buildPiece(p: Placement, opts: BuildPieceOptions): THREE.Group {
  const hl = opts.highlight;
  const mat = new THREE.MeshStandardMaterial({
    color: p.color,
    roughness: 0.85,
    emissive: hl === "bad" ? 0xd00000 : hl === "mid" ? 0xff7a00 : 0x000000,
    emissiveIntensity: hl === "none" ? 0 : 0.45,
  });
  const b = new PieceBuilder(p, mat, hl, opts);
  const known = (FURNITURE_KINDS as readonly string[]).includes(p.kind);
  const build = (p.style && STYLE_BUILDERS[p.style]) || (known ? KIND_BUILDERS[p.kind] : buildBox);
  build(b);
  // The piece material may be unused (e.g. a TV); keep it reachable so disposeGroup frees it.
  if (!b.g.children.some((c) => (c as THREE.Mesh).material === mat)) mat.dispose();

  const plate = (pad: number, y: number, m: THREE.Material) => {
    const geo = new THREE.PlaneGeometry(p.w + pad, p.d + pad);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    b.mesh(geo, m);
  };
  if (hl !== "none") plate(0.16, 0.003, WARN_MAT[hl]);
  if (opts.selected) plate(0.1, 0.004, SELECT_MAT);

  const g = b.g;
  g.name = p.id;
  g.position.set(p.x, 0.002 + (opts.baseZ ?? defaultBaseZ(p)), p.y);
  g.rotation.y = -p.rot;
  return g;
}
