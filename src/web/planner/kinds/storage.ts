/** Storage: wardrobe, shelf, free-standing clothes rail. */
import * as THREE from "three";
import { type PieceBuilder, std } from "./common.ts";

export function buildWardrobe(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h);
  const n = Math.max(1, Math.round(w / 0.5));
  const pts: THREE.Vector3[] = [];
  for (let i = 1; i < n; i++) {
    const x = -w / 2 + (w * i) / n;
    pts.push(new THREE.Vector3(x, 0.05, d / 2 + 0.002), new THREE.Vector3(x, h - 0.05, d / 2 + 0.002));
  }
  b.lines(pts);
}

export function buildShelf(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, -w / 2 + 0.02, d / 2, h);
  b.B(w / 2 - 0.02, -d / 2, 0, w / 2, d / 2, h);
  b.B(-w / 2, -d / 2, 0, w / 2, -d / 2 + 0.01, h);
  const n = Math.max(1, Math.round(h / 0.36));
  for (let i = 0; i <= n; i++) {
    const y = Math.min(h - 0.02, (i * h) / n);
    b.B(-w / 2 + 0.02, -d / 2, y, w / 2 - 0.02, d / 2, y + 0.02);
  }
}

export function buildClothesRail(b: PieceBuilder): void {
  const { w, d, h } = b;
  const m2 = std(0x3a3a3a, { metalness: 0.5, roughness: 0.4 });
  b.B(-w / 2, -0.02, 0, -w / 2 + 0.03, 0.02, h, m2);
  b.B(w / 2 - 0.03, -0.02, 0, w / 2, 0.02, h, m2);
  b.B(-w / 2, -0.02, h - 0.03, w / 2, 0.02, h, m2);
  b.B(-w / 2, -d / 2, 0, -w / 2 + 0.03, d / 2, 0.03, m2);
  b.B(w / 2 - 0.03, -d / 2, 0, w / 2, d / 2, 0.03, m2);
}

/** Nightstand, dresser, box, rug and any unknown kind: a plain box. */
export function buildBox(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h);
}
