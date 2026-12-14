// @vitest-environment node
import { expect, it } from "vitest";
import type { Rect } from "../../../src/shared/plan.ts";
import { bodyTarget, HANDLE_HIT, handleOffset } from "../../../src/web/planner/shape/handles.ts";

it("keeps 44 px targets that don't overlap, from a post to a long wall", () => {
  const scale = 50; // px per metre: our biggest room on a folded phone
  for (const [w, d] of [[0.12, 0.12], [1, 0.1], [4, 0.12], [3, 3]] as const) {
    const r: Rect = [1, 1, 1 + w, 1 + d];
    const body = bodyTarget(r, scale);
    for (const i of [0, 1] as const) {
      const size = (r[i + 2]! - r[i]) * scale;
      const half = ((body[i + 2]! - body[i]) * scale) / 2;
      expect(half * 2).toBeGreaterThanOrEqual(44 - 1e-6);
      // The edge handle's circle starts where the body's target ends, and its dot clears the edge itself.
      expect(size / 2 + handleOffset(size) - HANDLE_HIT).toBeGreaterThanOrEqual(half - 1e-6);
      expect(handleOffset(size)).toBeGreaterThanOrEqual(HANDLE_HIT);
    }
  }
});
