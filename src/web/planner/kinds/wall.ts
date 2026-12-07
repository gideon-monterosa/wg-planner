/** Wall pieces and mirrors: wall shelf, floating shelves, wall cabinet, picture frame, wall mirror, floor mirror. */
import { type PieceBuilder, std } from "./common.ts";

const mirrorGlass = () => std(0xbfdbe8, { metalness: 0.6, roughness: 0.1 });

/** Wall shelf and wall cabinet: one box. */
export function buildWallBox(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h);
}

export function buildWallShelves(b: PieceBuilder): void {
  const { w, d, h } = b;
  for (const t of [0, 0.38, 0.76]) {
    const z = (t * h) / 0.8;
    b.B(-w / 2, -d / 2, z, w / 2, d / 2, z + 0.03);
  }
}

/** Picture frame (wart, the picture in the piece colour) or wall mirror (wmirror). */
export function buildFrame(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h, std(0x2a2a2a));
  b.B(-w / 2 + 0.04, d / 2, 0.04, w / 2 - 0.04, d / 2 + 0.003, h - 0.04, b.p.kind === "wmirror" ? mirrorGlass() : b.mat);
}

export function buildFloorMirror(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h, std(0x2a2a2a));
  b.B(-w / 2 + 0.03, d / 2, 0.03, w / 2 - 0.03, d / 2 + 0.003, h - 0.03, mirrorGlass());
}
