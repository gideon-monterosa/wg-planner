/**
 * Pipe wardrobe: uprights between equal modules, each "hang" (rail + drawer box), "double" (two rails) or
 * "shelf" (five wooden shelves). `params.mods` lists the modules left to right; module width is w / mods.length.
 */
import * as THREE from "three";
import type { Axis, PieceBuilder } from "./common.ts";

export const PIPE_MODULES = ["hang", "double", "shelf"] as const;
export type PipeModule = (typeof PIPE_MODULES)[number];

export function pipeModules(params: Record<string, unknown>): PipeModule[] {
  const m = Array.isArray(params.mods) ? params.mods.filter((x): x is PipeModule => (PIPE_MODULES as readonly unknown[]).includes(x)) : [];
  return m.length ? m : ["shelf"];
}

const CL = [0x2b2e35, 0x3d4048, 0xe9e5dc, 0x7d8a99, 0xb7aa96, 0x1f2126, 0xd9cbb3, 0x5b5f68];

export function buildPipe(b: PieceBuilder): void {
  const { w, d, h } = b;
  const mods = pipeModules(b.p.params);
  const mw = w / mods.length;
  const bk = -d / 2;
  const sd = Math.min(0.38, d - 0.02);
  const pipeM = new THREE.MeshStandardMaterial({
    color: 0x3b3b3b,
    metalness: 0.5,
    roughness: 0.45,
    emissive: b.mat.emissive,
    emissiveIntensity: b.mat.emissiveIntensity,
  });
  const woodM = new THREE.MeshStandardMaterial({ color: 0xcfa878, roughness: 0.7 });
  const cyl = (len: number, r: number, rot: Axis, x: number, y: number, z: number) => b.cyl(len, r, rot, x, y, z, pipeM, 8);
  const slab = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, col: number) =>
    b.slab(x0, z0, y0, x1, z1, y1, new THREE.MeshStandardMaterial({ color: col, roughness: 1 }));
  const clothes = (x0: number, x1: number, ytop: number, ylen: number, seed: number) => {
    const n = Math.max(2, Math.floor((x1 - x0 - 0.08) / 0.045));
    for (let k = 0; k < n; k++) {
      const x = x0 + 0.06 + (k * (x1 - x0 - 0.12)) / n;
      const L = ylen * (0.75 + (0.25 * ((k * 7 + seed) % 5)) / 4);
      slab(x, bk + 0.03, ytop - L, x + 0.03, bk + 0.45, ytop, CL[(k * 3 + seed) % CL.length]);
    }
  };
  const fz = bk + sd;
  for (let i = 0; i <= mods.length; i++) {
    const x = -w / 2 + i * mw + (i === 0 ? 0.02 : i === mods.length ? -0.02 : 0);
    cyl(h, 0.017, null, x, h / 2, fz);
    cyl(sd, 0.014, "z", x, h - 0.03, bk + sd / 2);
    cyl(0.06, 0.03, null, x, 0.01, fz);
  }
  mods.forEach((m, i) => {
    const x0 = -w / 2 + i * mw;
    const x1 = x0 + mw;
    if (m === "shelf") {
      for (const y of [0.08, 0.46, 0.84, 1.22, 1.6]) b.B(x0 + 0.02, bk, y, x1 - 0.02, fz + 0.02, y + 0.025, woodM);
    }
    if (m === "hang") {
      cyl(mw, 0.013, "x", (x0 + x1) / 2, h - 0.13, bk + 0.22);
      clothes(x0, x1, h - 0.15, 0.9, i);
      b.B(x0 + 0.02, bk, 0.12, x1 - 0.02, Math.min(d / 2, bk + 0.46), 0.56, woodM);
    }
    if (m === "double") {
      cyl(mw, 0.013, "x", (x0 + x1) / 2, h - 0.13, bk + 0.22);
      cyl(mw, 0.013, "x", (x0 + x1) / 2, 1.0, bk + 0.22);
      clothes(x0, x1, h - 0.15, 0.62, i + 2);
      clothes(x0, x1, 0.98, 0.55, i + 5);
      b.B(x0 + 0.02, bk, 0.06, x1 - 0.02, fz + 0.02, 0.085, woodM);
    }
  });
}
