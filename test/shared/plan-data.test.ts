// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { FloorPlan } from "../../src/shared/plan.ts";
import { geometryCheck, roomInsert, roomsOnOtherFloors, versionCheck } from "../../scripts/plan-data.mjs";

const plan = (rooms: FloorPlan["rooms"], walls: FloorPlan["walls"] = []): FloorPlan => ({
  schema: 1,
  ceiling: { type: "flat", h: 2.5 },
  rooms,
  walls,
  fixtures: [],
});
const room = (key: string, roomId: number | null, rect: [number, number, number, number]) =>
  ({ key, roomId, finish: "parquet", rects: [rect], note: "" }) as FloorPlan["rooms"][0];

describe("plan-data floor:put checks", () => {
  it("uses the file's version (or --expect-version) and aborts when the floor moved on", () => {
    const current = { id: 1, version: 5 };
    expect(versionCheck({ current, seedVersion: 5 })).toEqual({});
    expect(versionCheck({ current, seedVersion: 4 }).error).toBe(
      "floor changed since you read it: v4 → v5; run floor:get again and re-apply your edit (or pass --force)",
    );
    expect(versionCheck({ current, seedVersion: 4, expectVersion: 5 })).toEqual({});
    expect(versionCheck({ current, seedVersion: 5, expectVersion: 3 }).error).toMatch(/v3 → v5/);
    expect(versionCheck({ current, seedVersion: 4, force: true })).toMatchObject({ warning: expect.stringMatching(/--force/) });
    // A seed without a version keeps working, with a warning; a new floor needs no version.
    expect(versionCheck({ current, seedVersion: undefined })).toMatchObject({ warning: expect.stringMatching(/No "version"/) });
    expect(versionCheck({ current: undefined, seedVersion: 3 })).toEqual({});
  });

  it("refuses rooms that are on another floor", () => {
    const rooms = [
      { id: 1, name: "Kitchen", floor_id: 2 },
      { id: 2, name: "Bath", floor_id: 1 },
      { id: 3, name: "Hall", floor_id: null },
    ];
    const floors = [{ id: 1, name: "1st floor" }, { id: 2, name: "Ground floor" }];
    const p = plan([room("k", 1, [0, 0, 1, 1]), room("b", 2, [2, 0, 3, 1]), room("h", 3, [4, 0, 5, 1]), room("x", null, [6, 0, 7, 1])]);
    expect(roomsOnOtherFloors(p, rooms, floors, 1)).toEqual(['room "k" → Kitchen is already on Ground floor']);
    expect(roomsOnOtherFloors(p, rooms, floors, null)).toHaveLength(2);
  });

  it("separates new geometry problems from ones the floor already had", () => {
    const before = plan([room("a", null, [0, 0, 3, 3]), room("b", null, [2, 0, 5, 3])]);
    const after = plan([...before.rooms, room("c", null, [4.5, 0, 6, 3])]);
    expect(geometryCheck(after, before)).toEqual({ added: ["b overlaps c"], old: ["a overlaps b"] });
    expect(geometryCheck(before, undefined)).toEqual({ added: ["a overlaps b"], old: [] });
  });

  it("creates a room with the owner from ownerEmail", () => {
    expect(roomInsert({ name: "Manu's room", owner: { id: 7 } })).toMatch(/VALUES \('Manu''s room', 7, /);
    expect(roomInsert({ name: "Shared", owner: null })).toMatch(/VALUES \('Shared', NULL, /);
  });
});
