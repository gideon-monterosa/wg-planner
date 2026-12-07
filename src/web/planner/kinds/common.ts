/**
 * Shared helpers for the furniture mesh builders, ported from the Zimmer 1 artifact's `mkMesh`.
 *
 * Local piece coordinates (three.js): x = u (width), y = height, z = v (depth, front = +z). The origin is the
 * centre of the footprint on the floor (or on the surface the piece stands on). The helpers keep the artifact's
 * argument order, e.g. `B(x0, z0, y0, x1, z1, y1)` with z = depth and y = height.
 */
import * as THREE from "three";
import type { Placement } from "../../../shared/plan.ts";

export type Highlight = "none" | "bad" | "mid";

/** How one end of an angled rail (crail) is held; computed by the geometry module (`railEnds`). */
export interface RailEnd {
  /** Wall plate, sideways arm to a solid thing, or a foot down to the surface below. */
  m: "wall" | "side" | "foot";
  /** Distance from the rail's end to the wall (wall mode). */
  t: number;
  /** Length of the sideways arm (side mode). */
  sd: number;
  /** Direction of the arm along u: 1 or -1. */
  sdir: number;
  /** Height of the surface under the end (foot mode). */
  sz: number;
}

/** Extra scene knowledge a piece may need. Today only the crail's two ends. */
export interface RailEndsProvider {
  ends?: RailEnd[];
}

export interface BuildPieceOptions {
  highlight: Highlight;
  ctx?: RailEndsProvider;
  /** Draws the yellow selection plate under the piece. */
  selected?: boolean;
  /** Height of the piece's bottom in world units; defaults to {@link defaultBaseZ}. */
  baseZ?: number;
}

/** Marks a material (or texture) as shared so {@link disposeGroup} leaves it alone. */
export function shared<T extends THREE.Material | THREE.Texture>(m: T): T {
  m.userData.shared = true;
  return m;
}

/** Black edge lines, as in the artifact. */
export const LINE = shared(new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.6 }));

export function std(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, ...extra });
}

export type Axis = "x" | "y" | "z" | null;

/** Collects the meshes of one piece and tags every object with the placement id for picking. */
export class PieceBuilder {
  readonly g = new THREE.Group();
  readonly w: number;
  readonly d: number;
  readonly h: number;

  readonly p: Placement;
  /** The piece material: its colour plus the warning glow. */
  readonly mat: THREE.MeshStandardMaterial;
  readonly hl: Highlight;
  readonly opts: BuildPieceOptions;

  constructor(p: Placement, mat: THREE.MeshStandardMaterial, hl: Highlight, opts: BuildPieceOptions) {
    this.p = p;
    this.mat = mat;
    this.hl = hl;
    this.opts = opts;
    this.w = p.w;
    this.d = p.d;
    this.h = Math.max(p.h, 0.01);
    this.tag(this.g);
  }

  /** True when the piece glows red or orange (the artifact's `mat.emissiveIntensity > 0`). */
  get lit(): boolean {
    return this.hl !== "none";
  }

  tag<T extends THREE.Object3D>(o: T): T {
    o.userData.placementId = this.p.id;
    return o;
  }

  mesh(geo: THREE.BufferGeometry, m: THREE.Material = this.mat): THREE.Mesh {
    const me = this.tag(new THREE.Mesh(geo, m));
    this.g.add(me);
    return me;
  }

  edges(geo: THREE.BufferGeometry, threshold?: number): THREE.LineSegments {
    const l = this.tag(new THREE.LineSegments(new THREE.EdgesGeometry(geo, threshold), LINE));
    this.g.add(l);
    return l;
  }

  /** Line segments from point pairs, drawn with the edge material. */
  lines(pts: THREE.Vector3[], m: THREE.LineBasicMaterial = LINE): void {
    if (!pts.length) return;
    this.g.add(this.tag(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), m)));
  }

  /** Box from (x0, z0, y0) to (x1, z1, y1) with edge lines. */
  B(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, m?: THREE.Material): THREE.Mesh {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const me = this.mesh(geo, m);
    this.edges(geo);
    return me;
  }

  /** Box without edge lines. */
  slab(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, m: THREE.Material): THREE.Mesh {
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.mesh(geo, m);
  }

  /** Cylinder of length L and radius r along an axis (null or "y" = vertical), centred at (x, y, z). */
  cyl(L: number, r: number, ax: Axis, x: number, y: number, z: number, m?: THREE.Material, segs = 12): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(r, r, L, segs);
    if (ax === "x") geo.rotateZ(Math.PI / 2);
    if (ax === "z") geo.rotateX(Math.PI / 2);
    geo.translate(x, y, z);
    return this.mesh(geo, m);
  }

  /** Rounded box: rounded corners in plan, bevelled top and bottom edges. */
  RB(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, m: THREE.Material | undefined, r: number): THREE.Mesh {
    const W = x1 - x0;
    const D = z1 - z0;
    const H = y1 - y0;
    r = Math.max(0.0005, Math.min(r, W / 2 - 0.001, D / 2 - 0.001, H / 2 - 0.001));
    const sh = new THREE.Shape();
    sh.moveTo(-W / 2 + r, -D / 2);
    sh.lineTo(W / 2 - r, -D / 2);
    sh.quadraticCurveTo(W / 2, -D / 2, W / 2, -D / 2 + r);
    sh.lineTo(W / 2, D / 2 - r);
    sh.quadraticCurveTo(W / 2, D / 2, W / 2 - r, D / 2);
    sh.lineTo(-W / 2 + r, D / 2);
    sh.quadraticCurveTo(-W / 2, D / 2, -W / 2, D / 2 - r);
    sh.lineTo(-W / 2, -D / 2 + r);
    sh.quadraticCurveTo(-W / 2, -D / 2, -W / 2 + r, -D / 2);
    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: Math.max(0.001, H - 2 * r),
      bevelEnabled: true,
      bevelThickness: r,
      bevelSize: 0,
      bevelSegments: 3,
      curveSegments: 6,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate((x0 + x1) / 2, y0 + r, (z0 + z1) / 2);
    return this.mesh(geo, m);
  }

  /** A thin board from (x0, z0) to (x1, z1) in plan, between heights y0 and y1, thickness t. */
  seg(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, t: number, m?: THREE.Material): THREE.Mesh {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const geo = new THREE.BoxGeometry(L, y1 - y0, t);
    geo.rotateY(-Math.atan2(z1 - z0, x1 - x0));
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.mesh(geo, m);
  }
}

export type KindBuilder = (b: PieceBuilder) => void;

/** A canvas 2D context, or null where there is no DOM canvas (tests, workers). */
export function canvas2d(w: number, h: number): { c: HTMLCanvasElement; x: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  let x: CanvasRenderingContext2D | null = null;
  try {
    x = c.getContext("2d");
  } catch {
    x = null;
  }
  return x ? { c, x } : null;
}

/** Disposes every geometry and every non-shared material under `root` and detaches its children. */
export function disposeGroup(root: THREE.Object3D): void {
  root.traverse((o) => {
    const any = o as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    any.geometry?.dispose();
    const mats = any.material ? (Array.isArray(any.material) ? any.material : [any.material]) : [];
    for (const m of mats) if (!m.userData.shared) m.dispose();
  });
  root.clear();
}
