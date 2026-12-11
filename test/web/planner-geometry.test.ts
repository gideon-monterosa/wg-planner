import { describe, expect, it } from "vitest";
import {
  aabb, areaWithHeadroom, buildRoomContext, carry, ceilingAt, check, findFreeSpot, findTop, findWallSpot, footprintSamples,
  gaps, headroomLines, inDoorSwing, inPlacement, isFree, isWall, netFloorArea, placementZ0, railEnds, roomArea, roomBounds,
  roomCeiling, snapToWalls, surfaceAt, unionArea, yAtHeight,
} from "../../src/web/planner/geometry.ts";
import { NICHE_D, NICHE_L, piece, RD, RW, WX, Y_FLAT, YE, zimmer1Plan as plan } from "./fixtures/zimmer1-plan.ts";

const PI = Math.PI;
const POST = 1.68; // y through the post
const ctx = buildRoomContext(plan, "z1");
const ctxEastClosed = buildRoomContext(plan, "z1", ["door-e"]);
const ctxWestClosed = buildRoomContext(plan, "z1", ["door-w"]);

describe("ceiling", () => {
  const c = roomCeiling(plan, "z1");
  it("follows the north slope from the kneewall up to the flat ceiling", () => {
    expect(ceilingAt(c, 3, 0)).toBeCloseTo(1.55, 5);
    expect(ceilingAt(c, 3, 0.5)).toBeCloseTo(1.55 + Math.tan((38 * PI) / 180) * 0.5, 5);
    expect(ceilingAt(c, 3, 1)).toBeCloseTo(2.331, 3);
    expect(ceilingAt(c, 3, 2)).toBe(2.63);
    expect(ceilingAt(c, 3, 4.28)).toBe(2.63);
    expect(ceilingAt(c, -0.3, -0.1)).toBeCloseTo(1.55, 5); // clamped at the eave
  });
  it("finds the headroom contours", () => {
    expect(Y_FLAT).toBeCloseTo(1.382, 3);
    expect(yAtHeight(c, 2.2).north).toBeCloseTo(0.832, 3);
    expect(yAtHeight(c, 2.63).north).toBeCloseTo(Y_FLAT, 6);
    expect(yAtHeight(c, 1.4).north).toBeNull();
    const lines = headroomLines(c, [1.8, 2.0, 2.2], 0, RD);
    expect(lines.map((l) => l.h)).toEqual([1.8, 2.0, 2.2]);
    expect(lines.every((l) => l.side === "north")).toBe(true);
    expect(ceilingAt({ type: "flat", h: 2.4 }, 1, 1)).toBe(2.4);
  });
});

describe("room", () => {
  it("has the artifact's areas", () => {
    expect(roomBounds(plan, "z1")).toEqual([-NICHE_D, 0, RW, RD]);
    // Union of the rects, niche included: 0.61×1.45 + 2.82×2.62 + 3.35×4.28.
    expect(roomArea(plan, "z1")).toBeCloseTo(22.611, 3);
    // Without the niche it is the listing's 21.7 m².
    expect(roomArea(plan, "z1") - NICHE_D * NICHE_L).toBeCloseTo(21.73, 2);
    // The artifact shows 22.0 m² (rects minus the counter body 1.08×0.52 = 22.05); the counter fixture here
    // includes its 3 cm top overhang (1.11×0.55), which gives 22.00.
    expect(netFloorArea(plan, "z1")).toBeCloseTo(22.0, 1);
    // The artifact's "area with ceiling ≥ 2.20 m" (2 cm rows) gives exactly 16.9096 for these values.
    expect(areaWithHeadroom(plan, "z1", 2.2)).toBeCloseTo(16.9096, 4);
    expect(unionArea([[0, 0, 2, 2], [1, 1, 3, 3]])).toBeCloseTo(7, 9);
  });

  it("tells floor, walls and fixtures apart", () => {
    expect(isWall(ctx, -0.3, 1)).toBe(false); // niche
    expect(isWall(ctx, -0.3, 2)).toBe(true); // west of the alcove, south of the niche
    expect(isWall(ctx, 2, 3)).toBe(true); // hall nook
    expect(isFree(ctx, 2.76, POST)).toBe(false); // post
    expect(isFree(ctx, 2.3, 2.3)).toBe(false); // counter
    expect(isFree(ctx, 6.12, 2.5)).toBe(false); // radiator (low solid fixture)
    expect(isFree(ctx, 2.65, 2.0)).toBe(true); // curtain doesn't block the floor
    expect(isFree(ctx, 2.0, 0.5)).toBe(true); // skylight never blocks
  });

  it("derives the doors from the wall openings", () => {
    const w = ctx.doors.find((d) => d.id === "door-w")!;
    expect(w.hinge).toEqual([0.13, YE]);
    expect(w.closedDir).toEqual([1, 0]);
    expect(w.openDir).toEqual([0, -1]);
    expect(w.width).toBeCloseTo(0.8, 9);
    const e = ctx.doors.find((d) => d.id === "door-e")!;
    expect(e.hinge).toEqual([2.82, 4.1]);
    expect(e.closedDir).toEqual([0, -1]);
    expect(e.openDir).toEqual([1, 0]);
    expect(inDoorSwing(ctx, 0.5, 2.3).map((d) => d.id)).toEqual(["door-w"]);
    expect(inDoorSwing(ctxWestClosed, 0.5, 2.3)).toEqual([]);
  });
});

describe("placement helpers", () => {
  it("samples, contains and bounds a turned footprint", () => {
    const p = piece({ kind: "box", w: 1, d: 0.5, h: 1, x: 3, y: 2, rot: PI / 2 });
    expect(footprintSamples(p).length).toBe(26 * 14);
    expect(inPlacement(p, 3, 2.45)).toBe(true);
    expect(inPlacement(p, 3.3, 2)).toBe(false);
    const b = aabb(p);
    expect(b[0]).toBeCloseTo(2.75, 9);
    expect(b[3]).toBeCloseTo(2.5, 9);
  });
});

describe("check", () => {
  const wardrobe = piece({ kind: "pipe", name: "Pipe wardrobe", w: 2.7, d: 0.5, h: 2.0, x: WX - 1.35, y: RD - 0.25, rot: PI });

  it("fits the 2.70 m pipe wardrobe on the south wall", () => {
    const r = check(ctxEastClosed, [wardrobe], wardrobe);
    expect(r.bad).toBe(false);
    expect(r.wall).toBe(false);
    expect(r.tall).toBe(false);
    expect(r.ceil).toBe(2.63);
    expect(r.doors).toEqual([]);
    expect(r.mid).toBe(false);
    // With the east door in use it stands in its swing (why the artifact closes it for this spot).
    const open = check(ctx, [wardrobe], wardrobe);
    expect(open.bad).toBe(false);
    expect(open.doors).toEqual(["east door (to hall nook)"]);
    expect(open.mid).toBe(true);
  });

  it("flags a 2.20 m wardrobe under the kneewall as too tall", () => {
    const p = piece({ kind: "wardrobe", w: 1.5, d: 0.6, h: 2.2, x: 4.5, y: 0.3 });
    const r = check(ctx, [p], p);
    expect(r.tall).toBe(true);
    expect(r.bad).toBe(true);
    expect(r.ceil).toBeCloseTo(1.55, 5);
  });

  it("reports the west door swing unless the door is closed", () => {
    const bed = piece({ kind: "bed", name: "Bed 140", w: 1.4, d: 2.0, h: 0.9, x: 0.8, y: 1.6 });
    const r = check(ctx, [bed], bed);
    expect(r.doors).toEqual(["west door (to hall)"]);
    expect(r.doorIds).toEqual(["door-w"]);
    expect(r.bad).toBe(false);
    expect(r.mid).toBe(true);
    expect(check(ctxWestClosed, [bed], bed).doors).toEqual([]);
  });

  it("detects walls, fixtures and overlap", () => {
    const a = piece({ kind: "box", name: "A", w: 1, d: 0.5, h: 0.8, x: 4, y: 2 });
    const b = piece({ kind: "box", name: "B", w: 1, d: 0.5, h: 0.8, x: 4.5, y: 2.2 });
    const rug = piece({ kind: "rug", name: "Rug", w: 2, d: 1.5, h: 0.01, x: 4.2, y: 2.1 });
    const all = [a, b, rug];
    expect(check(ctx, all, a).overlap).toEqual(["B"]);
    expect(check(ctx, all, a).overlapIds).toEqual([b.id]);
    expect(check(ctx, all, rug).overlap).toEqual([]);
    const far = { ...b, x: 5.2, y: 3 };
    expect(check(ctx, [a, far], a).overlap).toEqual([]);
    // Into the post, and through the west wall.
    expect(check(ctx, [], piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 2.76, y: 1.68 })).wall).toBe(true);
    expect(check(ctx, [], piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 0.1, y: 2 })).wall).toBe(true);
    // Under the beam shelf (2.16 m): a low box fits, a 2.2 m wardrobe hits it.
    expect(check(ctx, [], piece({ kind: "box", w: 0.1, d: 0.3, h: 0.5, x: 2.765, y: 1.9 })).wall).toBe(false);
    expect(check(ctx, [], piece({ kind: "wardrobe", w: 0.1, d: 0.3, h: 2.2, x: 2.765, y: 1.9 })).wall).toBe(true);
  });

  it("checks wall pieces for a wall behind them", () => {
    const tv = piece({ kind: "wtv", w: 1.23, d: 0.05, h: 0.71, x: 4.5, y: RD - 0.025, rot: PI });
    expect(placementZ0(ctx, [tv], tv)).toBe(0.8);
    const r = check(ctx, [tv], tv);
    expect(r.float).toBe(false);
    expect(r.bad).toBe(false);
    const loose = { ...tv, y: 3 };
    expect(check(ctx, [loose], loose).float).toBe(true);
    const low = { ...tv, z: 0.3, x: WX - 0.7 };
    expect(check(ctx, [low], low).wall).toBe(false);
  });

  it("finds holds for an angled rail's ends", () => {
    // Back end 3 cm from the south wall of the alcove, rail running north.
    const rail = piece({ kind: "crail", w: 0.5, d: 0.5, h: 0.95, x: 1.2, y: YE - 0.25 - 0.03, rot: PI });
    expect(placementZ0(ctx, [rail], rail)).toBe(1.07);
    const ends = railEnds(ctx, [rail], rail);
    // rot π: -v points south, so end 0 (back) faces the wall.
    expect(ends[0]!.mode).toBe("wall");
    expect(ends[0]!.ahead).toBeCloseTo(0.03, 5);
    expect(ends[1]!.mode).toBe("foot");
    expect(ends[1]!.surfaceZ).toBe(0);
    const r = check(ctx, [rail], rail);
    expect(r.ends).toHaveLength(2);
    expect(r.float).toBe(false);
  });
});

describe("on-top pieces", () => {
  it("stand on the counter", () => {
    const lamp = piece({ kind: "tlamp", name: "Nessino", w: 0.32, d: 0.32, h: 0.22, x: 2.3, y: 2.34 });
    expect(placementZ0(ctx, [lamp], lamp)).toBe(1.04);
    expect(surfaceAt(ctx, [lamp], lamp)).toMatchObject({ z: 1.04, name: "Wäscheabwurf counter", fixtureId: "counter", base: null });
    const r = check(ctx, [lamp], lamp);
    expect(r.wall).toBe(false);
    expect(r.overlap).toEqual([]);
    expect(r.doors).toEqual([]);
  });

  it("move and turn with their base", () => {
    const board = piece({ kind: "box", name: "Sideboard", w: 1.6, d: 0.4, h: 0.75, x: 4, y: 2.5 });
    const lamp = piece({ kind: "tlamp", w: 0.25, d: 0.25, h: 0.45, x: 4.6, y: 2.5 });
    const plantOnFloor = piece({ kind: "tplant", w: 0.2, d: 0.2, h: 0.3, x: 5.5, y: 3.5 });
    const all = [board, lamp, plantOnFloor];
    expect(placementZ0(ctx, all, lamp)).toBe(0.75);
    expect(surfaceAt(ctx, all, lamp).base?.id).toBe(board.id);
    const apply = carry(ctx, all, board);
    const next = apply({ ...board, x: 4.5, y: 3, rot: PI / 2 });
    const moved = next.find((p) => p.id === lamp.id)!;
    expect(moved.x).toBeCloseTo(4.5, 3);
    expect(moved.y).toBeCloseTo(3.6, 3);
    expect(moved.rot).toBeCloseTo(PI / 2, 9);
    expect(next.find((p) => p.id === plantOnFloor.id)).toBe(plantOnFloor);
    expect(placementZ0(ctx, next, moved)).toBe(0.75);
  });

  it("findTop puts a lamp on a free sideboard, or on a surface fixture", () => {
    const board = piece({ kind: "box", w: 1.6, d: 0.4, h: 0.75, x: 4, y: 2.5 });
    const lamp = piece({ kind: "tlamp", w: 0.25, d: 0.25, h: 0.45, x: 0, y: 0 });
    const onBoard = findTop(ctx, [board], lamp)!;
    expect(onBoard.x).toBeCloseTo(4.625, 1); // 5 cm in from the sideboard's east end
    expect(placementZ0(ctx, [board, onBoard], onBoard)).toBe(0.75);
    const onFixture = findTop(ctx, [], lamp)!;
    expect(placementZ0(ctx, [onFixture], onFixture)).toBeGreaterThan(1);
  });
});

describe("gaps and snapping", () => {
  const box = piece({ kind: "box", w: 1, d: 0.5, h: 0.8, x: 4.5, y: 2 });
  it("measures clearances to walls and fixtures", () => {
    const g = gaps(ctx, [box], box);
    expect(g.W.dist).toBeCloseTo(4.0, 1); // across the alcove to the west wall
    expect(g.E.dist).toBeCloseTo(1.07, 1); // to the radiator
    expect(g.N.dist).toBeCloseTo(1.75, 1);
    expect(g.S.dist).toBeCloseTo(2.03, 1);
    expect(g.N).toMatchObject({ x: 4.5, y: 1.75 });
  });
  it("stops at other floor pieces", () => {
    const other = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.8, x: 4.5, y: 3.5 });
    expect(gaps(ctx, [box, other], box).S.dist).toBeCloseTo(1.0, 1);
  });
  it("snaps to a wall within 7 cm", () => {
    const near = { ...box, y: RD - 0.25 - 0.05 };
    const s = snapToWalls(ctx, [near], near);
    expect(s.y).toBeCloseTo(RD - 0.25, 2);
    const far = { ...box, y: RD - 0.25 - 0.1 };
    expect(snapToWalls(ctx, [far], far)).toBe(far);
  });
});

describe("auto-placement", () => {
  it("finds a free spot that passes the check", () => {
    const bed = piece({ kind: "bed", w: 1.6, d: 2, h: 0.9, x: 0, y: 0 });
    const p = findFreeSpot(ctx, [], bed);
    const r = check(ctx, [p], p);
    expect(r.bad || r.doors.length > 0 || r.overlap.length > 0).toBe(false);
  });
  it("finds a wall spot with a wall behind", () => {
    const shelf = piece({ kind: "wshelf", w: 0.8, d: 0.25, h: 0.03, x: 0, y: 0 });
    const p = findWallSpot(ctx, [], shelf);
    const r = check(ctx, [p], p);
    expect(r.float).toBe(false);
    expect(r.bad).toBe(false);
  });
});
