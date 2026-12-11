/** Beds: the generic bed and the Pappbett (style "papp"). */
import { type PieceBuilder, std } from "./common.ts";

export function buildBed(b: PieceBuilder): void {
  const { w, d, h } = b;
  const white = std(0xfbfaf6, { roughness: 0.9 });
  const soft = std(0xf2efe8, { roughness: 1 });
  const duvet = std(0x7d8fa3, { roughness: 1 });
  const mt = Math.min(0.5, h);
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, 0.28);
  b.B(-w / 2 + 0.03, -d / 2 + 0.06, 0.28, w / 2 - 0.03, d / 2 - 0.03, mt - 0.04, white);
  b.B(-w / 2 + 0.02, -d / 2 + 0.55, mt - 0.05, w / 2 - 0.02, d / 2 - 0.01, mt + 0.01, duvet);
  b.B(-w / 2, -d / 2, 0, w / 2, -d / 2 + 0.06, h);
  const n = w > 1.2 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const pw = (w - 0.12) / n;
    b.B(-w / 2 + 0.06 + i * pw + 0.03, -d / 2 + 0.1, mt, -w / 2 + 0.06 + (i + 1) * pw - 0.03, -d / 2 + 0.5, mt + 0.12, soft);
  }
}

/** Pappbett: a cardboard honeycomb frame (the piece colour) under a white mattress with two pillows. */
export function buildPapp(b: PieceBuilder): void {
  const { w, d, h } = b;
  const white = std(0xfbfaf6, { roughness: 0.9 });
  const soft = std(0xf2efe8, { roughness: 1 });
  const kraft = b.mat;
  const fh = Math.min(0.33, h - 0.05);
  const t = 0.008;
  const nx = 3;
  const nz = Math.max(2, Math.round(d / 0.34));
  const hx = (w - 0.02) / (2 * nx);
  const hz = (d - 0.04) / (2 * nz);
  const X = (i: number) => -w / 2 + 0.01 + i * hx;
  const Z = (j: number) => -d / 2 + 0.02 + j * hz;
  for (let i = 0; i < 2 * nx; i++) {
    for (let j = 0; j <= 2 * nz; j++) {
      if ((i + j) % 2) continue;
      if (j + 1 <= 2 * nz) b.seg(X(i), Z(j), X(i + 1), Z(j + 1), 0, fh, t, kraft);
      if (j - 1 >= 0) b.seg(X(i), Z(j), X(i + 1), Z(j - 1), 0, fh, t, kraft);
    }
  }
  const mt = h;
  b.RB(-w / 2 + 0.01, -d / 2 + 0.01, fh, w / 2 - 0.01, d / 2 - 0.01, mt, white, 0.03);
  for (let i = 0; i < 2; i++) {
    const pw = (w - 0.06) / 2;
    b.RB(-w / 2 + 0.03 + i * pw + 0.02, -d / 2 + 0.05, mt - 0.01, -w / 2 + 0.03 + (i + 1) * pw - 0.02, -d / 2 + 0.45, mt + 0.12, soft, 0.05);
  }
}
