/** Seating: sofa, desk chair, beanbag, pouf. */
import * as THREE from "three";
import type { PieceBuilder } from "./common.ts";

export function buildSofa(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, 0.42);
  b.B(-w / 2, -d / 2, 0.42, w / 2, -d / 2 + 0.2, h);
  b.B(-w / 2, -d / 2, 0.42, -w / 2 + 0.15, d / 2, 0.62);
  b.B(w / 2 - 0.15, -d / 2, 0.42, w / 2, d / 2, 0.62);
}

export function buildChair(b: PieceBuilder): void {
  const { w, d, h } = b;
  const s = 0.47;
  b.B(-w / 2 + 0.05, -d / 2 + 0.05, s - 0.06, w / 2 - 0.05, d / 2 - 0.05, s);
  b.B(-w / 2 + 0.07, -d / 2 + 0.05, s, w / 2 - 0.07, -d / 2 + 0.12, h);
  b.B(-0.03, -0.03, 0.05, 0.03, 0.03, s - 0.06);
  b.B(-w / 2, -0.03, 0, w / 2, 0.03, 0.05);
  b.B(-0.03, -d / 2, 0, 0.03, d / 2, 0.05);
}

export function buildBeanbag(b: PieceBuilder): void {
  const { w, d, h } = b;
  const q = new THREE.SphereGeometry(0.5, 20, 14);
  q.scale(w, h * 1.2, d);
  q.translate(0, h * 0.45, 0);
  b.mesh(q);
}

export function buildPouf(b: PieceBuilder): void {
  const { w, h } = b;
  const q = new THREE.CylinderGeometry(w / 2, w / 2, h, 24);
  q.translate(0, h / 2, 0);
  b.mesh(q);
  b.edges(q, 40);
}
