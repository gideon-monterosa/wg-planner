/**
 * OMHU Teddy (style "teddy" on kind sofa): stacked 1 m mattresses with corduroy corner cushions on chrome
 * bookend bars. `params.cfg`: "sofa" (both mattresses stacked), "bed" (side by side, cushions on one) or "pit"
 * (side by side, cushions on opposite corners). The footprint depth `d` is the sofa's; bed and pit use 2 m.
 */
import * as THREE from "three";
import { canvas2d, type PieceBuilder, shared, std } from "./common.ts";

let cord: THREE.CanvasTexture | null | undefined;

/** The corduroy rib texture (white with light-grey ribs), shared by every Teddy. */
function cordTexture(): THREE.CanvasTexture | null {
  if (cord !== undefined) return cord;
  const cx = canvas2d(8, 2);
  if (!cx) return (cord = null);
  cx.x.fillStyle = "#fff";
  cx.x.fillRect(0, 0, 8, 2);
  cx.x.fillStyle = "#e0e0e0";
  cx.x.fillRect(5, 0, 3, 2);
  const t = shared(new THREE.CanvasTexture(cx.c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(36, 1);
  return (cord = t);
}

export type TeddyCfg = "sofa" | "bed" | "pit";

export function teddyCfg(params: Record<string, unknown>): TeddyCfg {
  const c = params.cfg;
  return c === "bed" || c === "pit" ? c : "sofa";
}

export function buildTeddy(b: PieceBuilder): void {
  const { w, d, g } = b;
  const chrome = std(0xdfe4e8, { metalness: 0.35, roughness: 0.25 });
  const cm = b.mat.clone();
  const tex = cordTexture();
  if (tex) {
    cm.map = tex;
    cm.needsUpdate = true;
  }
  const cfg = teddyCfg(b.p.params);
  const mh = 0.17;
  const MD = 1.0;
  const ch = 0.36;
  const AW = 0.35;
  const AT = 0.27;
  const bev = 0.025;

  /** A rounded profile `pts` extruded from a0 to a1 along x or z. */
  const prism = (pts: number[][], along: "x" | "z", a0: number, a1: number, m: THREE.Material) => {
    const r = 0.07;
    const sh = new THREE.Shape();
    const n = pts.length;
    for (let k = 0; k < n; k++) {
      const P = pts[k];
      const A = pts[(k + n - 1) % n];
      const C = pts[(k + 1) % n];
      const la = Math.hypot(A[0] - P[0], A[1] - P[1]);
      const lc = Math.hypot(C[0] - P[0], C[1] - P[1]);
      const rr = Math.min(r, la / 2.2, lc / 2.2);
      const p1 = [P[0] + ((A[0] - P[0]) * rr) / la, P[1] + ((A[1] - P[1]) * rr) / la];
      const p2 = [P[0] + ((C[0] - P[0]) * rr) / lc, P[1] + ((C[1] - P[1]) * rr) / lc];
      if (k === 0) sh.moveTo(p1[0], p1[1]);
      else sh.lineTo(p1[0], p1[1]);
      sh.quadraticCurveTo(P[0], P[1], p2[0], p2[1]);
    }
    sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, {
      depth: Math.max(0.001, a1 - a0 - 2 * bev),
      bevelEnabled: true,
      bevelThickness: bev,
      bevelSize: bev * 0.8,
      bevelSegments: 3,
      curveSegments: 5,
    });
    if (along === "x") {
      geo.rotateY(Math.PI / 2);
      geo.translate(a0 + bev, 0, 0);
    } else geo.translate(0, 0, a0 + bev);
    b.mesh(geo, m);
  };

  /** Corner cushion (arm + back) on the mattress [x0,x1]×[z0,z1] at height y; sx: arm side, sz: back side. */
  const cushion = (x0: number, x1: number, z0: number, z1: number, y: number, sx: number, sz: number) => {
    const xo = sx < 0 ? x0 : x1;
    const zo = sz < 0 ? z0 : z1;
    const xm = (x0 + x1) / 2;
    const y1 = y + ch;
    prism([[xo, y], [xo - sx * AW, y], [xo - sx * AT, y1], [xo, y1]], "z", z0 + 0.01, z1 - 0.01, cm);
    const bx0 = sx < 0 ? x0 + 0.01 : xm + 0.006;
    const bx1 = sx < 0 ? xm - 0.006 : x1 - 0.01;
    prism(
      [[zo, y], [zo - sz * AW, y], [zo - sz * AT, y1], [zo, y1]].map((q) => [-q[0], q[1]]),
      "x",
      bx0,
      bx1,
      cm,
    );
  };
  const RBm = (z0: number, z1: number, y0: number) => b.RB(-w / 2 + 0.005, z0 + 0.005, y0, w / 2 - 0.005, z1 - 0.005, y0 + mh, cm, 0.05);

  const zb = -d / 2;
  if (cfg === "sofa") {
    RBm(zb, zb + MD, 0);
    RBm(zb, zb + MD, mh);
    cushion(-w / 2, w / 2, zb, zb + MD, 2 * mh - 0.01, -1, -1);
    cushion(-w / 2, w / 2, zb, zb + MD, 2 * mh - 0.01, 1, -1);
  } else {
    RBm(zb, zb + MD, 0);
    RBm(zb + MD, zb + 2 * MD, 0);
    if (cfg === "bed") {
      cushion(-w / 2, w / 2, zb, zb + MD, mh - 0.01, -1, -1);
      cushion(-w / 2, w / 2, zb, zb + MD, mh - 0.01, 1, -1);
    } else {
      cushion(-w / 2, w / 2, zb, zb + MD, mh - 0.01, -1, -1);
      cushion(-w / 2, w / 2, zb + MD, zb + 2 * MD, mh - 0.01, 1, 1);
    }
  }

  // Bars: bookends under the bottom mattress, back bar ~1.2 m, side bars ~0.6 m; two feet each slide under it.
  const r = 0.0125;
  const yb = 0.64;
  const o = 0.03;
  const fl = 0.22;
  const LB = Math.min(1.2, w - 0.3);
  const LS = Math.min(0.6, MD - 0.2);
  const zc = zb + MD / 2;
  const jt = (x: number, y: number, z: number) => {
    const m = b.tag(new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), chrome));
    m.position.set(x, y, z);
    g.add(m);
  };
  b.cyl(LB, r, "x", 0, yb, zb - o, chrome);
  for (const k of [-1, 1]) {
    jt((k * LB) / 2, yb, zb - o);
    jt((k * LB) / 2, 0.0125, zb - o);
    b.cyl(yb - 0.012, r, "y", (k * LB) / 2, yb / 2 + 0.006, zb - o, chrome);
    b.cyl(fl, r, "z", (k * LB) / 2, 0.0125, zb - o + fl / 2, chrome);
  }
  for (const sx of [-1, 1]) {
    const xs = sx * (w / 2 + o);
    b.cyl(LS, r, "z", xs, yb, zc, chrome);
    for (const k of [-1, 1]) {
      jt(xs, yb, zc + (k * LS) / 2);
      jt(xs, 0.0125, zc + (k * LS) / 2);
      b.cyl(yb - 0.012, r, "y", xs, yb / 2 + 0.006, zc + (k * LS) / 2, chrome);
      b.cyl(fl, r, "x", xs - (sx * fl) / 2, 0.0125, zc + (k * LS) / 2, chrome);
    }
  }
}
