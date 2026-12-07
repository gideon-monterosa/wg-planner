// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FloorPlanSchema, type FloorPlan, type Wall } from "../../../src/shared/plan.ts";
import { reapplyRoomChanges, validateDraft, isDirty } from "../../../src/web/planner/shape/draft.ts";
import { applyDrag, dragCandidates } from "../../../src/web/planner/shape/drag.ts";
import {
  addFixture, addOpening, addRect, deleteSelection, nudgeSelection, openingFromRel, openingStartRel, setOwnCeiling, setWall, switchCeilingType,
} from "../../../src/web/planner/shape/edits.ts";
import {
  clampOpening, doorArc, fromRel, hitFixture, hitOpening, hitRect, hitWall, moveOpening, newOpening, openingProblems, removeRect, roomFixtures,
  roomWalls, setEdge, setOpeningWidth, setWallRect, snapMoveRect, snapShift, snapValue, toRel, uniqueId,
} from "../../../src/web/planner/shape/geom.ts";

/** Two rooms side by side: a (0..4 × 0..3) with a niche, b (4.12..7 × 0..3), a 12 cm wall between them. */
const plan: FloorPlan = FloorPlanSchema.parse({
  schema: 1,
  ceiling: { type: "gable", pitchDeg: 38, northEaveY: 0, northKneewallH: 1.5, southEaveY: 6, southKneewallH: 1.0, flatH: 2.6 },
  rooms: [
    { key: "a", roomId: 1, rects: [[0, 0, 4, 3], [1, 3, 2, 3.5]] },
    { key: "b", roomId: 2, rects: [[4.12, 0, 7, 3]] },
  ],
  walls: [
    { id: "w-mid", rect: [4, 0, 4.12, 3], openings: [{ kind: "door", id: "d1", from: 1, to: 1.82, hinge: "start", swing: -1 }] },
    { id: "w-south", rect: [0, 3, 4, 3.12], openings: [{ kind: "window", id: "win", from: 2.5, to: 3.5, sill: 0.9, top: 2 }] },
    { id: "w-far", rect: [10, 0, 10.12, 3] },
  ],
  fixtures: [
    { id: "post", kind: "post", name: "Post", rect: [2, 1, 2.12, 1.12], z1: 2.4, roomKey: "a" },
    { id: "loose", kind: "radiator", name: "Radiator", rect: [0.1, 0.5, 0.2, 1.5], z0: 0.1, z1: 0.6 },
    { id: "b-shelf", kind: "shelf", name: "Shelf", rect: [5, 0, 5.5, 0.3], z1: 2, roomKey: "b" },
  ],
});

describe("snapping", () => {
  it("snaps to 1 cm, or to a candidate within 5 cm", () => {
    expect(snapValue(1.234, [])).toEqual({ v: 1.23, to: null });
    expect(snapValue(3.97, [4, 4.12])).toEqual({ v: 4, to: 4 });
    expect(snapValue(3.94, [4])).toEqual({ v: 3.94, to: null });
    expect(snapValue(4.09, [4, 4.12]).v).toBe(4.12);
  });

  it("snaps a moved interval by whichever end is nearest a candidate", () => {
    expect(snapShift(1, 2, 0.97, [4])).toBeCloseTo(0.97);
    expect(snapShift(1, 2, 1.97, [4])).toBeCloseTo(2); // the east end lands on 4
    expect(snapMoveRect([1, 1, 2, 2], 0.333, 0, { x: [], y: [] })).toEqual([1.33, 1, 2.33, 2]);
    // A post at 12.615 dragged straight south keeps its x (no jump to the wall face 5 mm away, no grid rounding).
    expect(snapMoveRect([12.615, 2.49, 12.735, 2.61], 0.002, 0.1, { x: [12.61], y: [] })).toEqual([12.615, 2.59, 12.735, 2.71]);
  });
});

describe("rectangles", () => {
  it("moves an edge and keeps a minimum size", () => {
    expect(setEdge([0, 0, 4, 3], "e", 4.5)).toEqual([0, 0, 4.5, 3]);
    expect(setEdge([0, 0, 4, 3], "w", 5, 0.2)).toEqual([3.8, 0, 4, 3]);
    expect(setEdge([0, 0, 4, 3], "s", -1, 0.2)).toEqual([0, 0, 4, 0.2]);
  });

  it("converts to and from cm relative to the room origin", () => {
    expect(toRel([9.91, 0.87, 12.73, 3.49], [9.3, 0.87])).toEqual({ x: 61, y: 0, w: 282, d: 262 });
    expect(fromRel({ x: 61, y: 0, w: 282, d: 262 }, [9.3, 0.87])).toEqual([9.91, 0.87, 12.73, 3.49]);
    expect(fromRel({ x: 0, y: 0, w: 0, d: 1 }, [0, 0])).toBeNull();
  });

  it("adds a niche and never removes the last rectangle", () => {
    const r = addRect(plan, "b");
    expect(r.plan.rooms[1]!.rects).toHaveLength(2);
    expect(r.sel).toEqual({ t: "rect", i: 1 });
    expect(r.plan.rooms[1]!.rects[1]![1]).toBe(3); // against the south edge
    expect(removeRect([[0, 0, 1, 1]], 0)).toEqual([[0, 0, 1, 1]]);
    expect(removeRect([[0, 0, 1, 1], [1, 0, 2, 1]], 0)).toEqual([[1, 0, 2, 1]]);
  });

  it("drags a room edge onto the neighbouring wall within 5 cm", () => {
    const t = { t: "rectEdge", room: "a", i: 0, edge: "e" } as const;
    const next = applyDrag(plan, t, -0.47, 0, dragCandidates(plan, t));
    expect(next.rooms[0]!.rects[0]).toEqual([0, 0, 3.53, 3]);
    const widen = applyDrag(plan, { t: "rectEdge", room: "a", i: 1, edge: "e" }, 0.517, 0, dragCandidates(plan, { t: "rectEdge", room: "a", i: 1, edge: "e" }));
    expect(widen.rooms[0]!.rects[1]).toEqual([1, 3, 2.52, 3.5]);
    // 3 cm short of the post's room edge? No: snaps to the wall face at 4.
    const snapped = applyDrag(next, t, 0.44, 0, dragCandidates(next, t));
    expect(snapped.rooms[0]!.rects[0]![2]).toBe(4);
  });
});

describe("walls and openings", () => {
  const mid = plan.walls[0]!;

  it("finds the walls and fixtures of a room", () => {
    expect(roomWalls(plan, "a").map((w) => w.id)).toEqual(["w-mid", "w-south"]);
    expect(roomFixtures(plan, "a").map((f) => f.id)).toEqual(["post", "loose"]);
    expect(roomFixtures(plan, "b").map((f) => f.id)).toEqual(["b-shelf"]);
  });

  it("keeps openings inside the wall", () => {
    expect(clampOpening([0, 3], 2.5, 0.82)).toEqual({ from: 2.18, to: 3 });
    expect(clampOpening([0, 3], -1, 0.82)).toEqual({ from: 0, to: 0.82 });
    expect(clampOpening([0, 0.5], 0, 0.82)).toEqual({ from: 0, to: 0.5 });
    expect(moveOpening(mid, "d1", 2.9).openings[0]).toMatchObject({ from: 2.18, to: 3 });
    expect(setOpeningWidth(mid, "d1", 0.9).openings[0]).toMatchObject({ from: 1, to: 1.9 });
  });

  it("drags a door along its wall, keeping its width", () => {
    const t = { t: "openingMove", wallId: "w-mid", id: "d1" } as const;
    const next = applyDrag(plan, t, 5, 0.3, dragCandidates(plan, t)); // x ignored on a north-south wall
    expect(next.walls[0]!.openings[0]).toMatchObject({ from: 1.3, to: 2.12 });
    const end = applyDrag(plan, { t: "openingEnd", wallId: "w-mid", id: "d1", end: "to" }, 0, -0.7, { x: [], y: [] });
    expect(end.walls[0]!.openings[0]).toMatchObject({ from: 1, to: 1.2 }); // minimum 20 cm
  });

  it("moves openings with a moved wall and refuses to turn a wall that has openings", () => {
    const moved = setWallRect(mid, [4, 0.5, 4.12, 3.5])!;
    expect(moved.openings[0]).toMatchObject({ from: 1.5, to: 2.32 });
    const shorter = setWallRect(mid, [4, 0, 4.12, 1.5])!;
    expect(shorter.openings[0]).toMatchObject({ from: 0.68, to: 1.5 });
    expect(setWallRect(mid, [4, 0, 8, 0.12])).toBeNull();
    expect(setWall(plan, "w-mid", { rect: [4, 0, 8, 0.12] })).toBeNull();
    expect(setWall(plan, "w-far", { rect: [10, 0, 14, 0.12] })!.walls[2]!.rect).toEqual([10, 0, 14, 0.12]);
  });

  it("reports openings outside their wall or overlapping", () => {
    const w: Wall = { id: "x", rect: [0, 0, 2, 0.1], kind: "interior", openings: [
      { kind: "window", id: "a", from: 0.2, to: 1, sill: 1, top: 2 },
      { kind: "window", id: "b", from: 0.9, to: 1.5, sill: 1, top: 2 },
      { kind: "window", id: "c", from: 1.8, to: 2.3, sill: 1, top: 2 },
    ] };
    expect(openingProblems(w)).toEqual(["c sticks out of wall x", "a and b overlap"]);
  });

  it("adds a door opening into the room and a window", () => {
    expect(newOpening("door", plan.walls[0]!, plan, "a")).toMatchObject({ kind: "door", from: 1.09, to: 1.91, swing: -1, id: "a-door" }); // room a is west
    expect(newOpening("door", plan.walls[0]!, plan, "b")).toMatchObject({ swing: 1 }); // room b is east
    const r = addOpening(plan, "a", "w-south", "window");
    expect(r.plan.walls[1]!.openings).toHaveLength(2);
    expect(r.sel).toMatchObject({ t: "opening", wallId: "w-south" });
  });

  it("places an opening from a typed start in cm from the room origin", () => {
    expect(openingStartRel(mid, 1, [0, 0])).toBe(100);
    expect(openingFromRel(mid, 150, 0.82, [0, 0])).toEqual({ from: 1.5, to: 2.32 });
    expect(openingFromRel(mid, 290, 0.82, [0, 0])).toEqual({ from: 2.18, to: 3 });
  });

  it("draws a door's swing from its hinge", () => {
    const a = doorArc(mid, mid.openings[0] as Extract<Wall["openings"][number], { kind: "door" }>);
    expect(a.hinge).toEqual([4, 1]);
    expect(a.r).toBeCloseTo(0.8);
    expect(a.open).toEqual([-1, 0]);
  });
});

describe("hit tests", () => {
  it("finds openings, walls, fixtures and rectangles at a point", () => {
    expect(hitOpening(plan.walls, 4.06, 1.4, 0.05)?.opening.id).toBe("d1");
    expect(hitOpening(plan.walls, 4.06, 2.5, 0.05)).toBeNull();
    expect(hitWall(plan.walls, 4.15, 2.5, 0.05)?.id).toBe("w-mid");
    expect(hitWall(plan.walls, 4.3, 2.5, 0.05)).toBeNull();
    expect(hitFixture(plan.fixtures, 2.05, 1.05, 0)?.id).toBe("post");
    expect(hitRect(plan.rooms[0]!.rects, 1.5, 3.2)).toBe(1);
    expect(hitRect(plan.rooms[0]!.rects, 5, 5)).toBe(-1);
  });
});

describe("edits", () => {
  it("adds fixtures with sensible defaults and unique ids", () => {
    const r = addFixture(plan, "a", "post");
    const f = r.plan.fixtures.at(-1)!;
    expect(f).toMatchObject({ kind: "post", roomKey: "a", solid: true, z0: 0, id: "a-post" });
    expect(f.rect[2] - f.rect[0]).toBeCloseTo(0.12);
    const light = addFixture(r.plan, "a", "light").plan.fixtures.at(-1)!;
    expect(light.solid).toBe(false);
    const curtain = addFixture(plan, "a", "curtain").plan.fixtures.at(-1)!;
    expect(curtain.params).toMatchObject({ state: "closed" });
    expect(uniqueId("a-post", ["a-post", "a-post-2"])).toBe("a-post-3");
    expect(uniqueId("Größe x", [])).toBe("Gr-e-x");
  });

  it("deletes and nudges the selection", () => {
    expect(deleteSelection(plan, "a", { t: "fixture", id: "post" }).fixtures.map((f) => f.id)).not.toContain("post");
    expect(deleteSelection(plan, "a", { t: "opening", wallId: "w-mid", id: "d1" }).walls[0]!.openings).toEqual([]);
    expect(deleteSelection(plan, "a", { t: "wall", id: "w-far" }).walls).toHaveLength(2);
    const n = nudgeSelection(plan, "a", { t: "fixture", id: "post" }, 0, 0.1);
    expect(n.fixtures[0]!.rect).toEqual([2, 1.1, 2.12, 1.22]);
  });

  it("switches the room to its own ceiling and back", () => {
    const own = setOwnCeiling(plan, "a", true);
    expect(own.rooms[0]!.ceiling).toEqual(plan.ceiling);
    const off = setOwnCeiling(own, "a", false);
    expect("ceiling" in off.rooms[0]!).toBe(false);
    expect(switchCeilingType(plan.ceiling, "flat", plan.ceiling)).toEqual({ type: "flat", h: 2.6 });
    expect(switchCeilingType({ type: "flat", h: 2.4 }, "gable", plan.ceiling)).toMatchObject({ type: "gable", flatH: 2.4, pitchDeg: 38 });
  });
});

describe("draft", () => {
  it("validates with the schema and geometry and names what is wrong", () => {
    expect(validateDraft(plan).ok).toBe(true);
    const bad: FloorPlan = { ...plan, fixtures: [...plan.fixtures, { ...plan.fixtures[0]! }] };
    const r = validateDraft(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join("\n")).toMatch(/Duplicate fixture id "post"/);
    const overlap = validateDraft({ ...plan, rooms: plan.rooms.map((x) => (x.key === "b" ? { ...x, rects: [[3.5, 0, 7, 3]] } : x)) });
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.errors).toContain("a overlaps b");
    const out = validateDraft({ ...plan, walls: plan.walls.map((w) => (w.id === "w-mid" ? { ...w, openings: [{ ...w.openings[0]!, from: 2.5, to: 3.4 }] } : w)) });
    expect(out.ok).toBe(false);
    const flipped = validateDraft({ ...plan, fixtures: plan.fixtures.map((f) => (f.id === "post" ? { ...f, rect: [2, 1, 1, 2] } : f)) });
    expect(flipped.ok).toBe(false);
    if (!flipped.ok) expect(flipped.errors[0]).toMatch(/^Fixture Post, rect: A rectangle needs/);
  });

  it("doesn't block saving for geometry problems the base plan already had", () => {
    const broken: FloorPlan = { ...plan, walls: plan.walls.map((w) => (w.id === "w-mid" ? { ...w, openings: [{ ...w.openings[0]!, from: 2.5, to: 3.4 }] } : w)) };
    expect(validateDraft(broken).ok).toBe(false);
    // Editing a fixture on a floor with an old stranded opening: fine.
    const edited = nudgeSelection(broken, "a", { t: "fixture", id: "post" }, 0.1, 0);
    expect(validateDraft(edited, broken).ok).toBe(true);
    // A new problem is still reported, and only that one.
    const overlap = { ...edited, rooms: edited.rooms.map((x) => (x.key === "b" ? { ...x, rects: [[3.5, 0, 7, 3]] as FloorPlan["rooms"][0]["rects"] } : x)) };
    const r = validateDraft(overlap, broken);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toEqual(["a overlaps b"]);
  });

  it("re-applies my room's changes on top of someone else's save", () => {
    // Mine: the niche wider, the post moved, the window removed, a new skylight, a lower kneewall.
    let mine = applyDrag(plan, { t: "rectEdge", room: "a", i: 1, edge: "e" }, 0.5, 0, { x: [], y: [] });
    mine = nudgeSelection(mine, "a", { t: "fixture", id: "post" }, 0.1, 0);
    mine = deleteSelection(mine, "a", { t: "opening", wallId: "w-south", id: "win" });
    mine = addFixture(mine, "a", "skylight").plan;
    mine = { ...mine, ceiling: { ...plan.ceiling, northKneewallH: 1.4 } as FloorPlan["ceiling"] };
    // Theirs: room b got a niche, the far wall moved, and they also moved the post.
    const theirs: FloorPlan = {
      ...plan,
      rooms: plan.rooms.map((r) => (r.key === "b" ? { ...r, rects: [...r.rects, [5, 3, 6, 3.5]] } : r)),
      walls: plan.walls.map((w) => (w.id === "w-far" ? { ...w, rect: [11, 0, 11.12, 3] } : w)),
      fixtures: plan.fixtures.map((f) => (f.id === "post" ? { ...f, rect: [2, 2, 2.12, 2.12] } : f)),
    };
    const r = reapplyRoomChanges(plan, mine, theirs, "a");
    expect(r.plan.rooms[0]!.rects[1]).toEqual([1, 3, 2.5, 3.5]);
    expect(r.plan.rooms[1]!.rects).toHaveLength(2); // theirs kept
    expect(r.plan.walls.find((w) => w.id === "w-far")!.rect[0]).toBe(11); // theirs kept
    expect(r.plan.walls.find((w) => w.id === "w-south")!.openings).toEqual([]); // mine
    expect(r.plan.fixtures.find((f) => f.id === "post")!.rect).toEqual([2.1, 1, 2.22, 1.12]); // mine wins
    expect(r.plan.fixtures.some((f) => f.kind === "skylight")).toBe(true);
    expect(r.plan.ceiling).toMatchObject({ northKneewallH: 1.4 });
    expect(r.overwritten).toEqual(["fixture post"]);
    expect(validateDraft(r.plan).ok).toBe(true);
    expect(isDirty(plan, mine)).toBe(true);
    expect(isDirty(plan, structuredClone(plan))).toBe(false);
  });
});
