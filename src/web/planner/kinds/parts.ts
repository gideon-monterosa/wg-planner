/**
 * The generic `parts` kind: a piece described as primitives in its own coordinates (see PartSchema):
 * u = width (x), v = depth (front = +v), z = up; origin at the centre of the footprint on the floor.
 *
 * - box: `at` is the box centre, `size` = [u, v, z]; `radius` rounds the plan corners and bevels top and bottom.
 * - cylinder: `at` is the centre, `height` along `axis` (u, v or z); `radiusTop` is at the +axis end.
 * - sphere: `at` is the centre; `scale` = [u, v, z] stretches it into an ellipsoid.
 * - lathe: `profile` = [[r, z], …] turned around the vertical axis through `at`; z is relative to `at`'s z.
 *
 * Each part uses its `color` or the piece colour. Invalid params fall back to a plain box of the piece size.
 */
import * as THREE from "three";
import { type Part, PartsParamsSchema } from "../../../shared/plan.ts";
import { type PieceBuilder, std } from "./common.ts";
import { buildBox } from "./storage.ts";

export function parseParts(params: Record<string, unknown>): Part[] | null {
  const r = PartsParamsSchema.safeParse(params);
  return r.success ? r.data.parts : null;
}

export function buildParts(b: PieceBuilder): void {
  const parts = parseParts(b.p.params);
  if (!parts) {
    buildBox(b);
    return;
  }
  // One material per colour; parts without a colour share the piece material (and its warning glow).
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const matFor = (color: string | undefined) => {
    if (!color || color.toLowerCase() === b.p.color.toLowerCase()) return b.mat;
    let m = mats.get(color);
    if (!m) {
      m = std(color, { roughness: 0.85, emissive: b.mat.emissive, emissiveIntensity: b.mat.emissiveIntensity });
      mats.set(color, m);
    }
    return m;
  };
  for (const part of parts) {
    const m = matFor(part.color);
    const [u, v, z] = part.at;
    switch (part.shape) {
      case "box": {
        const [sw, sd, sh] = part.size;
        if (sw <= 0 || sd <= 0 || sh <= 0) break;
        if (part.radius && part.radius > 0) b.RB(u - sw / 2, v - sd / 2, z - sh / 2, u + sw / 2, v + sd / 2, z + sh / 2, m, part.radius);
        else b.B(u - sw / 2, v - sd / 2, z - sh / 2, u + sw / 2, v + sd / 2, z + sh / 2, m);
        break;
      }
      case "cylinder": {
        if (part.height <= 0) break;
        const geo = new THREE.CylinderGeometry(part.radiusTop, part.radiusBottom, part.height, 24);
        if (part.axis === "u") geo.rotateZ(-Math.PI / 2);
        if (part.axis === "v") geo.rotateX(Math.PI / 2);
        geo.translate(u, z, v);
        b.mesh(geo, m);
        break;
      }
      case "sphere": {
        if (part.radius <= 0) break;
        const geo = new THREE.SphereGeometry(part.radius, 20, 14);
        if (part.scale) geo.scale(part.scale[0], part.scale[2], part.scale[1]);
        geo.translate(u, z, v);
        b.mesh(geo, m);
        break;
      }
      case "lathe": {
        const geo = new THREE.LatheGeometry(
          part.profile.map(([r, pz]) => new THREE.Vector2(r, pz)),
          40,
        );
        geo.translate(u, z, v);
        // Lathe surfaces are open; draw both sides so a cup or shade isn't see-through from inside.
        const dm = m === b.mat ? Object.assign(b.mat.clone(), { side: THREE.DoubleSide }) : Object.assign(m, { side: THREE.DoubleSide });
        b.mesh(geo, dm);
        break;
      }
    }
  }
}
