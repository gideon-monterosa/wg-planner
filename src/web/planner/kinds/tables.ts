/** Tables: desk, rectangular table, round table. */
import * as THREE from "three";
import { type PieceBuilder, std } from "./common.ts";

export function buildDesk(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, h - 0.03, w / 2, d / 2, h);
  for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.B(a * (w / 2 - 0.03) - 0.02, c * (d / 2 - 0.03) - 0.02, 0, a * (w / 2 - 0.03) + 0.02, c * (d / 2 - 0.03) + 0.02, h - 0.03);
  }
}

export function buildTable(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, h - 0.03, w / 2, d / 2, h);
  for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.B(a * (w / 2 - 0.04) - 0.02, c * (d / 2 - 0.04) - 0.02, 0, a * (w / 2 - 0.04) + 0.02, c * (d / 2 - 0.04) + 0.02, h - 0.03);
  }
}

export function buildRoundTable(b: PieceBuilder): void {
  const { w, d, h } = b;
  const r = Math.min(w, d) / 2;
  const q = new THREE.CylinderGeometry(r, r, 0.03, 32);
  q.scale(w / (2 * r), 1, d / (2 * r));
  q.translate(0, h - 0.015, 0);
  b.mesh(q);
  b.edges(q, 40);
  const lg = std(0x2a2a2a, { metalness: 0.4, roughness: 0.5 });
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3;
    const q2 = new THREE.CylinderGeometry(0.012, 0.012, h - 0.03, 8);
    q2.translate(Math.cos(a) * r * 0.65, (h - 0.03) / 2, Math.sin(a) * r * 0.65);
    b.mesh(q2, lg);
  }
}
