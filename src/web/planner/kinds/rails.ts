/**
 * Pipe rails: wall rail with two wall points (wrail), with three (wrail2), and the angled rail (crail) whose two
 * ends are held by a wall plate, a sideways arm or a foot down. `params.clothes === false` hides the clothes;
 * crail `params.mA` / `params.mB` ask for an end mode ("auto" | "wall" | "side" | "foot").
 */
import * as THREE from "three";
import { WZ } from "../catalog.ts";
import { type Axis, type PieceBuilder, type RailEnd, std } from "./common.ts";

const CL = [0x2b2e35, 0xe9e5dc, 0x7d8a99, 0xb7aa96, 0x1f2126, 0xd9cbb3, 0x5b5f68, 0x8a6a4a];

/**
 * The crail's ends when the scene didn't compute them: the mode the piece asks for, if it can be drawn without
 * geometry ("wall" or "foot"), otherwise a foot down to the floor.
 */
export function fallbackRailEnds(params: Record<string, unknown>): RailEnd[] {
  return [params.mA, params.mB].map((want) => ({ m: want === "wall" ? "wall" : "foot", t: 0, sd: 0, sdir: 1, sz: 0 }));
}

export function buildPipeRail(b: PieceBuilder): void {
  const { w, d, h, p } = b;
  const pm = std(0x3b3b3b, { metalness: 0.55, roughness: 0.4 });
  const cyl = (len: number, r: number, ax: Axis, x: number, y: number, z: number) => b.cyl(len, r, ax, x, y, z, pm, 10);
  const fl = (x: number, y: number, z: number, ax: Axis) => cyl(0.012, 0.04, ax, x, y, z);
  const slab = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, col: number) =>
    b.slab(x0, z0, y0, x1, z1, y1, new THREE.MeshStandardMaterial({ color: col, roughness: 1 }));
  const show = p.params.clothes !== false;

  if (p.kind === "crail") {
    const L = d;
    const bk = -d / 2;
    const given = b.opts.ctx?.ends;
    const E = given && given.length >= 2 ? given : fallbackRailEnds(p.params);
    const za = -d / 2 - (E[0].m === "wall" ? E[0].t : 0);
    const zb = d / 2 + (E[1].m === "wall" ? E[1].t : 0);
    const ra = E[0].m !== "wall" ? -d / 2 + 0.03 : za;
    const rb = E[1].m !== "wall" ? d / 2 - 0.03 : zb;
    cyl(rb - ra, 0.014, "z", 0, h, (ra + rb) / 2);
    const z0 = p.z ?? WZ.crail ?? 1.07;
    E.slice(0, 2).forEach((e, i) => {
      const zs = i ? zb : za;
      if (e.m === "wall") {
        fl(0, h, zs + (i ? -0.006 : 0.006), "z");
      } else if (e.m === "side") {
        const zz = i ? d / 2 - 0.03 : -d / 2 + 0.03;
        const L2 = e.sd;
        if (L2 > 0.005) cyl(L2, 0.014, "x", (e.sdir * L2) / 2, h, zz);
        fl(e.sdir * (L2 - 0.006), h, zz, "x");
      } else {
        const zz = i ? d / 2 - 0.03 : -d / 2 + 0.03;
        const legB = e.sz - z0;
        cyl(h - legB, 0.014, null, 0, (h + legB) / 2, zz);
        fl(0, legB + 0.006, zz, null);
      }
    });
    if (show) {
      const n = Math.max(2, Math.floor((L - 0.1) / 0.05));
      for (let k = 0; k < n; k++) {
        const z = bk + 0.06 + (k * (L - 0.14)) / n;
        const len = h * (0.6 + (0.35 * ((k * 7) % 5)) / 4);
        slab(-0.22, z, h - len, 0.22, z + 0.03, h - 0.03, CL[(k * 3) % CL.length]);
      }
    }
    return;
  }

  const zr = -d / 2 + 0.28;
  const pts = p.kind === "wrail2" ? [-w / 2, 0, w / 2] : [-w / 2, w / 2];
  for (const x of pts) {
    const xx = x === -w / 2 ? x + 0.02 : x === w / 2 ? x - 0.02 : x;
    fl(xx, h, -d / 2 + 0.006, "z");
    cyl(0.27, 0.014, "z", xx, h, -d / 2 + 0.14);
  }
  cyl(w - 0.02, 0.014, "x", 0, h, zr);
  if (show) {
    const n = Math.max(2, Math.floor((w - 0.1) / 0.045));
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + 0.06 + (k * (w - 0.12)) / n;
      const len = h * (0.6 + (0.35 * ((k * 7) % 5)) / 4);
      slab(x, zr - 0.22, h - len, x + 0.03, zr + 0.22, h - 0.03, CL[(k * 3) % CL.length]);
    }
  }
}
