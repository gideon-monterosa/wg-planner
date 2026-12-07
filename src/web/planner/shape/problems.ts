/**
 * Geometry problems of a floor plan that the zod schema doesn't check: openings inside their walls and not
 * overlapping each other, rooms not overlapping each other. Pure (no React, no DOM): scripts/plan-data.mjs uses it
 * too, so it only imports .ts modules that Node can load with type stripping.
 */
import type { FloorPlan } from "../../../shared/plan.ts";
import { clipRect } from "../geometry/rect.ts";
import { openingProblems } from "./geom.ts";

/** The problems in plain words, each once. */
export function planProblems(plan: FloorPlan): string[] {
  const out: string[] = [];
  for (const w of plan.walls) out.push(...openingProblems(w));
  for (let i = 0; i < plan.rooms.length; i++) {
    for (let j = i + 1; j < plan.rooms.length; j++) {
      const a = plan.rooms[i]!;
      const b = plan.rooms[j]!;
      const hit = a.rects.some((p) =>
        b.rects.some((q) => {
          const c = clipRect(p, q);
          return c != null && (c[2] - c[0]) * (c[3] - c[1]) > 1e-4;
        }),
      );
      if (hit) out.push(`${a.label ?? a.key} overlaps ${b.label ?? b.key}`);
    }
  }
  return [...new Set(out)];
}

/** The problems of `plan` that `base` (the plan the edit started from) doesn't already have. */
export function newProblems(plan: FloorPlan, base: FloorPlan | undefined): string[] {
  const before = new Set(base ? planProblems(base) : []);
  return planProblems(plan).filter((p) => !before.has(p));
}
