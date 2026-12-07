#!/usr/bin/env node
/**
 * Checks My-furniture files offline, before the dry run: validates each model with FurnitureModelInputSchema and,
 * for `parts` models, prints the bounding box of the parts against the footprint (w × d) and height h.
 *
 *   node .claude/skills/add-furniture/check-parts.mjs data/furniture/<key>.json [...]
 *
 * Part conventions (see parts-guide.md): box, cylinder and sphere `at` is the shape's centre; a lathe's `at` is the
 * point on its vertical axis where profile z = 0, and profile z is measured up from there.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { FurnitureModelInputSchema } from "../../../src/shared/plan.ts";

const TOL = 0.01;
let failed = false;

function extent(p) {
  const [u, v, h] = p.at;
  switch (p.shape) {
    case "box": {
      const [a, b, c] = p.size;
      return [u - a / 2, u + a / 2, v - b / 2, v + b / 2, h - c / 2, h + c / 2];
    }
    case "cylinder": {
      const r = Math.max(p.radiusTop, p.radiusBottom);
      const half = p.height / 2;
      const axis = p.axis ?? "z";
      const du = axis === "u" ? half : r;
      const dv = axis === "v" ? half : r;
      const dz = axis === "z" ? half : r;
      return [u - du, u + du, v - dv, v + dv, h - dz, h + dz];
    }
    case "sphere": {
      const [su, sv, sz] = p.scale ?? [1, 1, 1];
      return [u - p.radius * su, u + p.radius * su, v - p.radius * sv, v + p.radius * sv, h - p.radius * sz, h + p.radius * sz];
    }
    case "lathe": {
      const r = Math.max(...p.profile.map(([x]) => x));
      const zs = p.profile.map(([, y]) => y);
      return [u - r, u + r, v - r, v + r, h + Math.min(...zs), h + Math.max(...zs)];
    }
  }
}

const f = (n) => n.toFixed(3);

for (const file of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(file, "utf8"));
  for (const [i, entry] of (Array.isArray(raw) ? raw : [raw]).entries()) {
    const { ownerEmail: _ignored, ...rest } = entry ?? {};
    const r = FurnitureModelInputSchema.safeParse(rest);
    const where = `${file} [${i}]`;
    if (!r.success) {
      console.log(`✗ ${where}\n${z.prettifyError(r.error)}`);
      failed = true;
      continue;
    }
    const m = r.data;
    console.log(`✓ ${where}: ${m.key} (${m.kind}${m.style ? `/${m.style}` : ""}) ${m.w} × ${m.d} × ${m.h} m`);
    if (m.kind !== "parts") continue;
    const parts = m.params.parts;
    const box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (const [j, p] of parts.entries()) {
      const e = extent(p);
      for (let k = 0; k < 6; k += 2) {
        box[k] = Math.min(box[k], e[k]);
        box[k + 1] = Math.max(box[k + 1], e[k + 1]);
      }
      const out =
        e[0] < -m.w / 2 - TOL || e[1] > m.w / 2 + TOL || e[2] < -m.d / 2 - TOL || e[3] > m.d / 2 + TOL || e[4] < -TOL || e[5] > m.h + TOL;
      if (out) {
        console.log(`  ! part ${j} (${p.shape}) sticks out: u ${f(e[0])}..${f(e[1])}, v ${f(e[2])}..${f(e[3])}, z ${f(e[4])}..${f(e[5])}`);
        failed = true;
      }
    }
    console.log(
      `  ${parts.length} parts span u ${f(box[0])}..${f(box[1])} (w ${f(box[1] - box[0])}), v ${f(box[2])}..${f(box[3])} (d ${f(box[3] - box[2])}), z ${f(box[4])}..${f(box[5])}`,
    );
    const slack = [m.w - (box[1] - box[0]), m.d - (box[3] - box[2]), m.h - box[5]];
    if (slack.some((s) => s > 0.05)) console.log(`  note: the parts are smaller than w/d/h by ${slack.map(f).join(" / ")} m (fine if intended)`);
    if (box[4] > TOL) console.log(`  note: the lowest part starts at z ${f(box[4])}; nothing touches the floor`);
  }
}
process.exit(failed ? 1 : 0);
