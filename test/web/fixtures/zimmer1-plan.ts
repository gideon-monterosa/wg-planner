/**
 * Zimmer 1 as a FloorPlan in the "Zimmer 1 planner" artifact's LOCAL coordinates (x from the west wall of the
 * alcove, y from the north kneewall; floor coordinates = local + (9.91, 0.87)). Values are the artifact's
 * defaults (DEF): pitch 38°, north kneewall 1.55 m, flat ceiling 2.63 m, post at 1.62 m, niche 0.61 × 1.45 m,
 * corner shelf 0.30 m deep, counter from 1.74 m. Reusable by other tests.
 */
import { FloorPlanSchema, PlacementSchema, type FloorPlan, type Placement } from "../../../src/shared/plan.ts";

export const RW = 6.17;
export const RD = 4.28;
export const XK = 2.82;
export const YE = 2.62;
export const POST_Y = 1.62;
export const NICHE_D = 0.61;
export const NICHE_L = 1.45;
export const SHELF_D = 0.3;
export const COUNTER_X = 1.74;
export const FLAT = 2.63;
/** Where the flat ceiling starts (the artifact's yb). */
export const Y_FLAT = (FLAT - 1.55) / Math.tan((38 * Math.PI) / 180);
/** East end of free south wall (the artifact's WX()). */
export const WX = RW - SHELF_D;

export const zimmer1Plan: FloorPlan = FloorPlanSchema.parse({
  schema: 1,
  ceiling: { type: "gable", pitchDeg: 38, northEaveY: 0, northKneewallH: 1.55, southEaveY: 7.46, southKneewallH: 1.0, flatH: FLAT },
  rooms: [
    {
      key: "z1",
      roomId: 1,
      rects: [
        [-NICHE_D, 0, 0, NICHE_L],
        [0, 0, XK, YE],
        [XK, 0, RW, RD],
      ],
    },
  ],
  walls: [
    { id: "n", kind: "eave", rect: [-NICHE_D - 0.12, -0.27, RW + 0.12, 0] },
    { id: "w-alcove", rect: [-0.12, NICHE_L, 0, YE + 0.12] },
    { id: "w-niche", rect: [-NICHE_D - 0.12, 0, -NICHE_D, NICHE_L + 0.12] },
    { id: "s-niche", rect: [-NICHE_D - 0.12, NICHE_L, -0.12, NICHE_L + 0.12] },
    {
      id: "s-alcove",
      rect: [-0.12, YE, 2.7, YE + 0.12],
      openings: [{ kind: "door", id: "door-w", name: "west door (to hall)", from: 0.13, to: 0.95, hinge: "start", swing: -1 }],
    },
    {
      id: "w-main",
      rect: [2.7, YE, XK, RD + 0.12],
      openings: [{ kind: "door", id: "door-e", name: "east door (to hall nook)", from: 3.28, to: 4.1, hinge: "end", swing: 1 }],
    },
    { id: "s-main", rect: [XK, RD, RW + 0.12, RD + 0.12] },
    {
      id: "e-gable",
      kind: "gable",
      rect: [RW, -0.27, RW + 0.12, RD + 0.12],
      openings: [{ kind: "window", id: "win-e", from: 1.72, to: 3.17, sill: 0.8, top: 2.11 }],
    },
  ],
  fixtures: [
    { id: "post", kind: "post", name: "post", roomKey: "z1", rect: [2.705, POST_Y, 2.825, POST_Y + 0.12], z0: 0, z1: FLAT - 0.16 },
    { id: "beam-shelf", kind: "beam", name: "beam shelf", roomKey: "z1", rect: [2.69, POST_Y + 0.12, 2.84, YE], z0: 2.16, z1: 2.3, surface: true },
    { id: "counter", kind: "counter", name: "Wäscheabwurf counter", roomKey: "z1", rect: [COUNTER_X, 2.07, 2.85, YE], z0: 0, z1: 1.04, surface: true },
    { id: "radiator", kind: "radiator", name: "radiator", roomKey: "z1", rect: [RW - 0.1, 1.78, RW + 0.01, 2.98], z0: 0.1, z1: 0.6 },
    { id: "corner-shelf", kind: "shelf", name: "built-in shelf", roomKey: "z1", rect: [RW - SHELF_D, 3.86, RW + 0.01, RD + 0.01], z0: 0, z1: 2.25, surface: true },
    { id: "curtain", kind: "curtain", name: "curtain", roomKey: "z1", rect: [2.625, Y_FLAT, 2.685, YE], z0: 0, z1: FLAT - 0.16, params: { state: "closed" } },
    { id: "skylight", kind: "skylight", name: "skylight", roomKey: "z1", rect: [1.85, 0.13, 2.65, 1.18], z0: 1.6, z1: 2.1, solid: false },
    { id: "light-1", kind: "light", name: "ceiling light", roomKey: "z1", rect: [1.12, 1.77, 1.48, 2.13], z0: FLAT - 0.07, z1: FLAT, solid: false },
  ],
});

let n = 0;
/** A placement with defaults filled in (zod), for tests. */
export function piece(o: Partial<Placement> & Pick<Placement, "kind" | "w" | "d" | "h" | "x" | "y">): Placement {
  return PlacementSchema.parse({ id: `p${++n}`, name: o.kind, color: "#888888", rot: 0, ...o });
}
