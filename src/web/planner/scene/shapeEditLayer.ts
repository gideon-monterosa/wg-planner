/**
 * Scene helpers for the shape editor (Room → Edit shape): dimming furniture while the room's shape is edited, and
 * the plan-view transform the editor's SVG overlay draws with.
 */
import * as THREE from "three";

/** Makes every material under `root` see-through (furniture stays visible but steps back while editing the shape). */
export function dimGroup(root: THREE.Object3D, opacity = 0.3): void {
  root.traverse((o) => {
    const any = o as THREE.Object3D & { material?: THREE.Material | THREE.Material[] };
    if (!any.material) return;
    const dim = (m: THREE.Material): THREE.Material => {
      // Shared materials are used by every piece: dim a private copy (disposeGroup disposes it, it isn't shared).
      const t = m.userData.shared ? m.clone() : m;
      if (t !== m) t.userData = { ...m.userData, shared: false };
      t.transparent = true;
      t.opacity = Math.min(t.opacity, opacity);
      t.depthWrite = false;
      return t;
    };
    any.material = Array.isArray(any.material) ? any.material.map(dim) : dim(any.material);
  });
}

/** Plan → screen pixels in plan view: px = sx·x + tx, py = sy·y + ty. */
export interface PlanView {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}

const A = new THREE.Vector3();
const B = new THREE.Vector3();

/** The affine plan → screen transform of a top-down camera, for a canvas of `width` × `height` CSS pixels. */
export function planViewOf(cam: THREE.Camera, width: number, height: number): PlanView {
  cam.updateMatrixWorld();
  A.set(0, 0, 0).project(cam);
  B.set(1, 0, 1).project(cam);
  const px = (v: THREE.Vector3) => ((v.x + 1) / 2) * width;
  const py = (v: THREE.Vector3) => ((1 - v.y) / 2) * height;
  const sx = px(B) - px(A);
  const sy = py(B) - py(A);
  return { sx, sy, tx: px(A), ty: py(A) };
}
