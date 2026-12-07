/**
 * A small sample floor for the dev gallery and tests: an attic room with a niche, post and beams under a gable
 * roof, a hall with a stair hole, and a second room. Loosely based on the Zimmer 1 sizes; not real data.
 */
import { type FloorPlan, FloorPlanSchema } from "../../../shared/plan.ts";

const raw = {
  schema: 1,
  ceiling: { type: "gable", pitchDeg: 38, northEaveY: 0, northKneewallH: 1.55, southEaveY: 7.46, southKneewallH: 1.0, flatH: 2.63 },
  rooms: [
    { key: "z1", roomId: null, label: "Zimmer 1", finish: "parquet", rects: [[-0.61, 0, 0, 1.45], [0, 0, 2.82, 2.62], [2.82, 0, 6.17, 4.28]] },
    { key: "hall", roomId: null, label: "Halle", finish: "parquet", rects: [[-1.5, 2.74, 2.7, 4.4], [-1.5, 4.4, 6.17, 5.3]] },
    { key: "bad", roomId: null, label: "Bad", finish: "tile", rects: [[-1.5, 5.42, 2.4, 7.46]] },
    { key: "kind2", roomId: null, label: "Kind 2", finish: "parquet", rects: [[2.52, 5.42, 6.17, 7.46]] },
    { key: "balkon", roomId: null, label: "Balkon", finish: "cement", rects: [[6.29, 0, 7.4, 7.46]] },
  ],
  walls: [
    { id: "n", kind: "eave", rect: [-1.62, -0.27, 6.29, 0] },
    { id: "s", kind: "eave", rect: [-1.62, 7.46, 6.29, 7.73] },
    { id: "niche-n", rect: [-0.73, 1.45, 0, 1.57] },
    { id: "niche-w", rect: [-0.73, 0, -0.61, 1.57] },
    { id: "z1-w", rect: [-0.12, 1.45, 0, 2.74] },
    { id: "z1-s", rect: [-1.62, 2.62, 2.7, 2.74], openings: [{ kind: "door", id: "d-w", from: 0.13, to: 0.95, hinge: "start", swing: -1 }] },
    { id: "z1-e2", rect: [2.7, 2.62, 2.82, 4.4], openings: [{ kind: "door", id: "d-e", from: 3.28, to: 4.1, hinge: "end", swing: 1 }] },
    { id: "z1-s2", rect: [2.82, 4.28, 6.17, 4.4] },
    {
      id: "gable-e",
      kind: "gable",
      rect: [6.17, -0.27, 6.29, 7.73],
      openings: [
        { kind: "window", id: "w-e", from: 1.72, to: 3.17, sill: 0.8, top: 2.11 },
        { kind: "door", id: "d-balkon", from: 5.8, to: 6.62, hinge: "start", swing: 1 },
      ],
    },
    { id: "gable-w", kind: "gable", rect: [-1.62, -0.27, -1.5, 7.73] },
    { id: "hall-s", rect: [-1.5, 5.3, 6.17, 5.42], openings: [
      { kind: "door", id: "d-bad", from: 0.2, to: 1.0, hinge: "start", swing: 1 },
      { kind: "door", id: "d-kind2", from: 3.0, to: 3.82, hinge: "end", swing: 1 },
    ] },
    { id: "bad-e", rect: [2.4, 5.42, 2.52, 7.46] },
  ],
  fixtures: [
    { id: "post", kind: "post", name: "post", rect: [2.705, 1.62, 2.825, 1.74], z1: 2.47, roomKey: "z1" },
    { id: "beam", kind: "beam", name: "beam", rect: [2.69, 0, 2.84, 2.62], z0: 2.47, z1: 2.63, solid: false, roomKey: "z1", params: { followCeiling: 0.16 } },
    { id: "beam-low", kind: "beam", name: "beam shelf", rect: [2.69, 1.74, 2.84, 2.62], z0: 2.16, z1: 2.3, surface: true, roomKey: "z1" },
    { id: "counter", kind: "counter", name: "Wäscheabwurf", rect: [1.74, 2.07, 2.85, 2.62], z1: 1.04, surface: true, roomKey: "z1" },
    { id: "radiator", kind: "radiator", name: "radiator", rect: [6.07, 1.78, 6.17, 2.98], z0: 0.1, z1: 0.6, roomKey: "z1" },
    { id: "shelf", kind: "shelf", name: "built-in shelf", rect: [5.87, 3.86, 6.17, 4.28], z1: 2.25, surface: true, roomKey: "z1", params: { back: "e" } },
    { id: "sky", kind: "skylight", name: "skylight", rect: [1.85, 0.13, 2.65, 1.18], z0: 2.0, z1: 2.6, solid: false, roomKey: "z1" },
    { id: "light1", kind: "light", name: "ceiling light", rect: [1.13, 1.78, 1.47, 2.12], z0: 2.56, z1: 2.63, solid: false, roomKey: "z1" },
    { id: "light2", kind: "light", name: "ceiling light", rect: [4.33, 2.33, 4.67, 2.67], z0: 2.56, z1: 2.63, solid: false, roomKey: "z1" },
    { id: "curtain", kind: "curtain", name: "curtain", rect: [2.735, 1.74, 2.795, 2.6], z0: 0, z1: 2.47, solid: false, roomKey: "z1", params: { state: "closed", color: "#cfc6b5" } },
    { id: "stair", kind: "stairhole", name: "stairs", rect: [0.0, 3.05, 2.5, 4.05], z1: 0, solid: true, roomKey: "hall" },
    { id: "rail", kind: "railing", name: "railing", rect: [0.0, 4.02, 2.5, 4.08], z1: 1.02, roomKey: "hall" },
    { id: "chim", kind: "chimney", name: "chimney", rect: [-1.46, 4.44, -1.14, 4.76], z1: 3.5, roomKey: "hall" },
  ],
};

export const SAMPLE_PLAN: FloorPlan = FloorPlanSchema.parse(raw);
