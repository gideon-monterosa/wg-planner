// @vitest-environment node
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FURNITURE_KINDS, type Placement, PlacementSchema } from "../../../src/shared/plan.ts";
import { CATALOG, CATS, WZ } from "../../../src/web/planner/catalog.ts";
import { MY_FURNITURE, PARTS_EXAMPLE } from "../../../src/web/planner/dev/gallery.ts";
import { SAMPLE_PLAN } from "../../../src/web/planner/dev/samplePlan.ts";
import { buildPiece, defaultBaseZ, disposeGroup } from "../../../src/web/planner/kinds/index.ts";
import { buildRoomMeshes, cutAwayWalls } from "../../../src/web/planner/roomMeshes.ts";

const place = (p: Omit<Placement, "id" | "modelId" | "x" | "y" | "rot" | "z" | "params"> & { params?: Record<string, unknown> }, id: string): Placement =>
  PlacementSchema.parse({ id, x: 1, y: 2, rot: 0.5, ...p });

/** Every mesh and line under the group carries the placement id. */
function expectTagged(g: THREE.Group, id: string) {
  let meshes = 0;
  g.traverse((o) => {
    expect(o.userData.placementId, `${o.type} in ${id}`).toBe(id);
    if ((o as THREE.Mesh).isMesh) meshes++;
  });
  expect(meshes).toBeGreaterThan(0);
}

describe("buildPiece", () => {
  it("builds every catalog item with tagged meshes", () => {
    CATALOG.forEach((it, i) => {
      const p = place({ ...it }, `c${i}`);
      const g = buildPiece(p, { highlight: "none" });
      expect(g).toBeInstanceOf(THREE.Group);
      expectTagged(g, p.id);
      disposeGroup(g);
    });
  });

  it("covers every furniture kind, the styles and highlights", () => {
    const kinds = new Set(CATALOG.map((c) => c.kind));
    for (const k of FURNITURE_KINDS) {
      if (kinds.has(k)) continue;
      // Kinds without a catalog entry (pipe, parts) are covered by the My-furniture pieces below.
      expect(["pipe", "parts"]).toContain(k);
    }
    for (const [i, p] of [...MY_FURNITURE, PARTS_EXAMPLE].entries()) {
      for (const highlight of ["none", "bad", "mid"] as const) {
        const g = buildPiece({ ...p, id: `m${i}` }, { highlight, selected: true });
        expectTagged(g, `m${i}`);
      }
    }
  });

  it("places the group in world coordinates", () => {
    const shelf = place({ kind: "wshelf", name: "Wall shelf", w: 0.8, d: 0.25, h: 0.03, color: "#c9a27a" }, "s");
    const g = buildPiece(shelf, { highlight: "none" });
    expect(g.position.x).toBe(1);
    expect(g.position.z).toBe(2);
    expect(g.position.y).toBeCloseTo((WZ.wshelf ?? 0) + 0.002);
    expect(g.rotation.y).toBeCloseTo(-0.5);
    expect(defaultBaseZ({ kind: "wshelf", z: 1.9 })).toBe(1.9);
    expect(defaultBaseZ({ kind: "bed", z: null })).toBe(0);
    expect(buildPiece(shelf, { highlight: "none", baseZ: 0.5 }).position.y).toBeCloseTo(0.502);
  });

  it("falls back to a box for invalid parts and takes crail ends from the context", () => {
    const bad = { ...PARTS_EXAMPLE, id: "bad", params: { parts: [{ shape: "cone" }] } };
    const g = buildPiece(bad, { highlight: "none" });
    expect(g.children.filter((c) => (c as THREE.Mesh).isMesh)).toHaveLength(1);

    const crail = place({ kind: "crail", name: "Angled rail", w: 0.5, d: 0.8, h: 0.95, color: "#3a3a3a" }, "cr");
    const count = (ends?: Parameters<typeof buildPiece>[1]["ctx"]) => buildPiece(crail, { highlight: "none", ctx: ends }).children.length;
    const wallSide = count({ ends: [{ m: "wall", t: 0.05, sd: 0, sdir: 1, sz: 0 }, { m: "side", t: 0, sd: 0.3, sdir: -1, sz: 0 }] });
    expect(wallSide).toBeGreaterThan(0);
    expect(wallSide).not.toBe(count());
  });

  it("has a typed catalog with categories", () => {
    expect(CATS.length).toBeGreaterThan(5);
    expect(CATALOG.every((c) => c.w > 0 && c.d > 0 && c.h > 0 && /^#[0-9a-f]{6}$/i.test(c.color))).toBe(true);
  });
});

describe("buildRoomMeshes", () => {
  it("builds the whole floor and a single room", () => {
    const floor = buildRoomMeshes(SAMPLE_PLAN);
    expect(floor.room.children.length).toBeGreaterThan(20);
    expect(floor.ceiling.children.length).toBeGreaterThan(0);
    expect(floor.labels.some((l) => l.layer === "room" && l.text === "Zimmer 1")).toBe(true);

    const z1 = buildRoomMeshes(SAMPLE_PLAN, { focus: "z1", closedDoors: ["d-w"] });
    expect(z1.bounds).toEqual([-0.61, 0, 6.17, 4.28]);
    expect(z1.labels.filter((l) => l.layer === "room").map((l) => l.text)).toEqual(["Zimmer 1"]);
    expect(z1.labels.some((l) => l.text === "closed")).toBe(true);
    expect(z1.labels.some((l) => l.layer === "contour" && l.text === "ceiling 2.20 m")).toBe(true);
    expect(z1.labels.some((l) => l.layer === "dim" && l.text === "6.78")).toBe(true);
    expect(z1.walls.length).toBeLessThan(floor.walls.length);

    // Walls between a camera south of the room and the room are hidden.
    cutAwayWalls(z1.walls, new THREE.Vector3(3, 5, 12));
    const south = z1.walls.find((w) => w.userData.wallId === "z1-s2");
    const north = z1.walls.find((w) => w.userData.wallId === "n");
    expect(south?.visible).toBe(false);
    expect(north?.visible).toBe(true);
    cutAwayWalls(z1.walls, null);
    expect(south?.visible).toBe(true);

    for (const g of [floor.room, floor.ceiling, z1.room, z1.ceiling]) disposeGroup(g);
  });

  it("draws the plan view flat and unlit, with the walls cut at the doors", () => {
    const rm = buildRoomMeshes(SAMPLE_PLAN, { focus: "z1" });
    const walls = new THREE.Box3();
    let wallColour = 0;
    rm.flat.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      if (!m.isMesh) return;
      expect(m.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      const b = new THREE.Box3().setFromObject(m);
      expect(b.max.y).toBeLessThan(0.02);
      if (m.material.color.getHexString() === "3d3a34" && m.material.opacity === 1) {
        wallColour++;
        walls.union(b);
      }
    });
    expect(wallColour).toBeGreaterThan(3);
    expect(walls.min.x).toBeLessThan(rm.bounds[0]);
    // Small screens get the two totals only, the depth along its line.
    expect(rm.compactLabels.map((l) => [l.text, !!l.turned])).toEqual([["6.78", false], ["4.28", true]]);
    for (const g of [rm.room, rm.flat, rm.ceiling]) disposeGroup(g);
  });
});
