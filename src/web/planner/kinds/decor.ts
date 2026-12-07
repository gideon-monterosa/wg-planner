/** Plants and decor: floor plant, small plant on top, books/decor on top. */
import * as THREE from "three";
import { type PieceBuilder, std } from "./common.ts";

export function buildPlant(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 4, -d / 4, 0, w / 4, d / 4, 0.35, std(0xb0703a));
  const geo = new THREE.SphereGeometry(Math.min(w, d) / 2, 14, 10);
  geo.scale(1, (h - 0.35) / Math.min(w, d), 1);
  geo.translate(0, 0.35 + (h - 0.35) / 2, 0);
  b.mesh(geo);
}

export function buildTablePlant(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w * 0.3, -d * 0.3, 0, w * 0.3, d * 0.3, h * 0.35, std(0xc9b08a));
  const q = new THREE.SphereGeometry(Math.min(w, d) / 2, 14, 10);
  q.scale(1, (h * 0.65) / Math.min(w, d), 1);
  q.translate(0, h * 0.35 + h * 0.3, 0);
  b.mesh(q);
}

export function buildDecor(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2 - 0.08, d / 2, h * 0.35);
  b.B(-w / 2 + 0.02, -d / 2 + 0.02, h * 0.35, w / 2 - 0.1, d / 2 - 0.02, h * 0.6, std(0xe8e2d6));
  const q = new THREE.CylinderGeometry(0.035, 0.045, h, 14);
  q.translate(w / 2 - 0.04, h / 2, 0);
  b.mesh(q, std(0x6a7f8a));
}
