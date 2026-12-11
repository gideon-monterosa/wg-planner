/** TV & media: TV on a stand (tv), TV on a low unit (tvunit, `params.sw` = screen width), wall TV, TV on top, speaker. */
import { type PieceBuilder, std } from "./common.ts";

const screen = () => std(0x1d2633, { roughness: 0.15, metalness: 0.4 });

export function buildTv(b: PieceBuilder): void {
  const { w, d, h, p } = b;
  const blk = std(0x151515, { roughness: 0.35, metalness: 0.2, emissive: b.mat.emissive, emissiveIntensity: b.mat.emissiveIntensity });
  const scr = screen();
  const swParam = typeof p.params.sw === "number" && p.params.sw > 0 ? p.params.sw : null;
  const sw = p.kind === "tv" ? w : (swParam ?? w * 0.85);
  const sh = sw * 0.5625;
  if (p.kind === "tv") {
    b.B(-0.3, -d / 2, 0, 0.3, d / 2, 0.03, blk);
    b.B(-0.04, -0.03, 0.03, 0.04, 0.03, h - sh + 0.05, blk);
    b.B(-sw / 2, -0.03, h - sh, sw / 2, 0.03, h, blk);
    b.B(-sw / 2 + 0.015, 0.031, h - sh + 0.015, sw / 2 - 0.015, 0.035, h - 0.015, scr);
  } else {
    b.B(-w / 2, -d / 2, 0, w / 2, d / 2, 0.5);
    b.B(-0.15, -0.08, 0.5, 0.15, 0.08, 0.52, blk);
    b.B(-0.03, -0.03, 0.52, 0.03, 0.03, 0.6, blk);
    b.B(-sw / 2, -0.05, h - sh, sw / 2, 0.0, h, blk);
    b.B(-sw / 2 + 0.015, 0.001, h - sh + 0.015, sw / 2 - 0.015, 0.004, h - 0.015, scr);
  }
}

export function buildWallTv(b: PieceBuilder): void {
  const { w, d, h } = b;
  const blk = std(0x151515, { roughness: 0.35, metalness: 0.2 });
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h, blk);
  b.B(-w / 2 + 0.012, d / 2, 0.012, w / 2 - 0.012, d / 2 + 0.003, h - 0.012, screen());
}

/** A TV standing on furniture: small foot, neck, panel. */
export function buildTopTv(b: PieceBuilder): void {
  const { w, d, h } = b;
  const blk = std(0x151515, { roughness: 0.35, metalness: 0.2 });
  b.B(-w * 0.22, -d / 2, 0, w * 0.22, d / 2, 0.015, blk);
  b.B(-0.035, -0.025, 0.015, 0.035, 0.025, 0.1, blk);
  b.B(-w / 2, -0.025, 0.07, w / 2, 0.025, h, blk);
  b.B(-w / 2 + 0.012, 0.026, 0.082, w / 2 - 0.012, 0.029, h - 0.012, screen());
}

export function buildSpeaker(b: PieceBuilder): void {
  const { w, d, h } = b;
  b.B(-w / 2, -d / 2, 0, w / 2, d / 2, h, std(0x2a2a2a, { roughness: 0.8 }));
}
