/** Lamps: floor lamp, table lamp, wall lamp and the Artemide Nessino (style "nessino"). */
import * as THREE from "three";
import { type PieceBuilder, std } from "./common.ts";

/** A glowing shade in the piece colour, or the warning glow when the piece is highlighted. */
function shadeMaterial(b: PieceBuilder, emissive: number): THREE.MeshStandardMaterial {
  const shade = std(b.p.color, {
    emissive: new THREE.Color(b.p.color).lerp(new THREE.Color(0xffd9a0), 0.5),
    emissiveIntensity: emissive,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  if (b.lit) {
    shade.emissive = b.mat.emissive.clone();
    shade.emissiveIntensity = b.mat.emissiveIntensity;
  }
  return shade;
}

/** Floor lamp (kind lamp) and table lamp (kind tlamp): round foot, thin stem, conical shade. */
export function buildLamp(b: PieceBuilder): void {
  const { w, d, h } = b;
  const metal = std(0x2a2a2a, { metalness: 0.4, roughness: 0.5 });
  const shade = shadeMaterial(b, b.lit ? 0.2 : 0.35);
  const r = Math.min(w, d) / 2;
  const sh = b.p.kind === "lamp" ? 0.32 : 0.2;
  const cy = (rt: number, rb: number, len: number, y: number, m: THREE.Material) => {
    const q = new THREE.CylinderGeometry(rt, rb, len, 20, 1, m === shade);
    q.translate(0, y, 0);
    b.mesh(q, m);
  };
  cy(r * 0.75, r * 0.8, 0.03, 0.015, metal);
  cy(0.012, 0.012, h - sh, (h - sh) / 2, metal);
  cy(r * 0.62, r, sh, h - sh / 2, shade);
}

export function buildWallLamp(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-0.05, -d / 2, 0.05, 0.05, -d / 2 + 0.02, 0.15, std(0x2a2a2a));
  const q = new THREE.CylinderGeometry(w * 0.35, w / 2, h * 0.6, 20, 1, true);
  q.translate(0, h * 0.55, 0.02);
  const m = b.lit ? Object.assign(b.mat.clone(), { side: THREE.DoubleSide }) : shadeMaterial(b, 0.35);
  b.mesh(q, m);
}

/** Artemide Nessino: flared foot and a mushroom shade with four rounded lobes around the rim. */
export function buildNessino(b: PieceBuilder): void {
  const { w, h, g } = b;
  const gl = b.mat.clone();
  gl.roughness = 0.25;
  const R0 = w / 2;
  const bR = 0.0625;
  const base = [[0, 0], [bR, 0], [bR, 0.006], [bR * 0.82, 0.02], [0.045, 0.05], [0.038, 0.085], [0.04, 0.1], [0, 0.1]].map(
    (q) => new THREE.Vector2(q[0], q[1]),
  );
  b.mesh(new THREE.LatheGeometry(base, 40), gl);

  const H = h - 0.1;
  const sp: THREE.Vector2[] = [];
  for (let k = 0; k <= 24; k++) {
    const a = ((k / 24) * Math.PI) / 2;
    sp.push(new THREE.Vector2(Math.max(0.0001, R0 * Math.cos(a)), 0.1 + H * 0.18 + H * 0.82 * Math.sin(a)));
  }
  sp.unshift(new THREE.Vector2(R0 * 0.93, 0.1 + H * 0.05), new THREE.Vector2(R0 * 0.99, 0.1 + H * 0.12));
  const sg = new THREE.LatheGeometry(sp, 64);
  const pa = sg.attributes.position;
  for (let k = 0; k < pa.count; k++) {
    const x = pa.getX(k);
    const z = pa.getZ(k);
    const y = pa.getY(k);
    const an = Math.atan2(z, x);
    if (Math.hypot(x, z) < 1e-4) continue;
    const rim = Math.max(0, 1 - (y - 0.1) / (H * 0.55));
    const f2 = 1 - 0.07 * rim * (0.5 - 0.5 * Math.cos(4 * an));
    pa.setX(k, x * f2);
    pa.setZ(k, z * f2);
  }
  sg.computeVertexNormals();
  const shade = b.lit
    ? Object.assign(b.mat.clone(), { side: THREE.DoubleSide })
    : std(b.p.color, { roughness: 0.25, emissive: new THREE.Color(b.p.color), emissiveIntensity: 0.3, side: THREE.DoubleSide });
  b.mesh(sg, shade);
  const bulb = b.tag(new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2b0 })));
  bulb.position.y = 0.1 + H * 0.25;
  g.add(bulb);
}
