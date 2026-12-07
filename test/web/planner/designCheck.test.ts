// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Placement } from "../../../src/shared/plan.ts";
import { designCheck, designScore, reachMap, roomOpenings, type DesignCheckItem } from "../../../src/web/planner/designCheck.ts";
import { buildRoomContext } from "../../../src/web/planner/geometry.ts";
import { piece, RW, zimmer1Plan } from "../fixtures/zimmer1-plan.ts";

const ctx = buildRoomContext(zimmer1Plan, "z1");
const find = (items: DesignCheckItem[], title: string) => {
  const it = items.find((i) => i.title === title);
  if (!it) throw new Error(`No "${title}" in ${items.map((i) => i.title).join(" | ")}`);
  return it;
};

/** A double bed with its headboard on the north kneewall (front facing south). */
const wallBed = () => piece({ kind: "bed", name: "Bed", w: 1.4, d: 2.0, h: 0.5, x: 4.5, y: 1.0 });

describe("roomOpenings", () => {
  it("finds the east window and both doors from the wall openings, seen from inside", () => {
    const os = roomOpenings(ctx);
    const win = os.find((o) => o.kind === "window")!;
    expect(win.id).toBe("win-e");
    expect(win.center[0]).toBeCloseTo(RW);
    expect(win.center[1]).toBeCloseTo((1.72 + 3.17) / 2);
    expect(win.inward).toEqual([-1, 0]);
    const doors = os.filter((o) => o.kind === "door").map((d) => d.id).toSorted();
    expect(doors).toEqual(["door-e", "door-w"]);
    expect(os.find((o) => o.id === "door-e")!.inward).toEqual([1, 0]);
    expect(os.find((o) => o.id === "door-w")!.inward).toEqual([0, -1]);
  });
});

describe("designCheck", () => {
  it("passes the headboard against a wall and fails a floating bed", () => {
    expect(find(designCheck(ctx, [wallBed()]), "Bed: headboard").status).toBe("ok");
    const floating = piece({ kind: "bed", name: "Bed", w: 1.4, d: 2.0, h: 0.5, x: 4.5, y: 2.2 });
    const r = find(designCheck(ctx, [floating]), "Bed: headboard");
    expect(r.status).toBe("bad");
    expect(r.detail).toMatch(/floats/);
  });

  it("flags a headboard against the window wall (read from the openings)", () => {
    // rot π/2 turns the back (-v) to the east, onto the window wall.
    const bed = piece({ kind: "bed", name: "Bed", w: 1.4, d: 2.0, h: 0.5, x: RW - 1.0, y: 2.45, rot: Math.PI / 2 });
    const r = find(designCheck(ctx, [bed]), "Bed: headboard");
    expect(r.status).toBe("mid");
    expect(r.detail).toMatch(/window wall/);
  });

  it("a bed in front of the only open door blocks every path", () => {
    const c = buildRoomContext(zimmer1Plan, "z1", ["door-w"]);
    const ok = designCheck(c, [wallBed()]);
    expect(find(ok, "Walking paths (60 cm)").status).toBe("ok");
    const blocking = piece({ kind: "bed", name: "Bed", w: 1.4, d: 2.0, h: 0.5, x: 3.85, y: 3.55, rot: Math.PI / 2 });
    const r = find(designCheck(c, [blocking]), "Walking paths (60 cm)");
    expect(r.status).toBe("bad");
    expect(r.detail).toContain("Bed");
    const shut = designCheck(buildRoomContext(zimmer1Plan, "z1", ["door-w", "door-e"]), [wallBed()]);
    expect(find(shut, "Walking paths").detail).toBe("Both doors are closed.");
  });

  it("computes the TV distance and height from the bed", () => {
    const tv = piece({ kind: "tv", name: "TV", w: 1.2, d: 0.25, h: 1.3, x: 4.5, y: 4.0, rot: Math.PI });
    const items = designCheck(ctx, [wallBed(), tv]);
    const dist = find(items, "TV: distance");
    // Pillow at y = 1.0 - 1.0 + 0.45 = 0.45 → 3.55 m; 1.2 m wide screen = 54", range 2.1–3.4 m.
    expect(dist.detail).toContain("About 3.5 m from the Bed");
    expect(dist.detail).toContain('54" 4K');
    expect(dist.status).toBe("mid");
    expect(find(items, "TV: height").detail).toMatch(/Screen centre 0\.96 m/);
    const near = { ...tv, y: 3.0 };
    expect(find(designCheck(ctx, [wallBed(), near]), "TV: distance").status).toBe("ok");
  });

  it("counts lamps for layered lighting", () => {
    const lamp = (x: number) => piece({ kind: "lamp", name: "Lamp", w: 0.35, d: 0.35, h: 1.5, x, y: 3.5 });
    expect(find(designCheck(ctx, []), "Layered lighting").status).toBe("bad");
    expect(find(designCheck(ctx, [lamp(4)]), "Layered lighting").status).toBe("mid");
    const two = find(designCheck(ctx, [lamp(4), lamp(5), piece({ kind: "wlamp", w: 0.2, d: 0.15, h: 0.25, x: 3.5, y: 0.08 })]), "Layered lighting");
    expect(two.status).toBe("ok");
    expect(two.detail).toMatch(/^3 lamps/);
  });

  it("uses the window from the openings for desk light and daylight", () => {
    // Desk with its back against the window wall: you face the window.
    const facing = piece({ kind: "desk", name: "Desk", w: 1.2, d: 0.6, h: 0.75, x: RW - 0.3, y: 2.45, rot: Math.PI / 2 });
    const items = designCheck(ctx, [facing]);
    expect(find(items, "Desk: light").detail).toMatch(/face the window/);
    // Desk on the south wall west of the window, facing south: window to the side.
    const side = piece({ kind: "desk", name: "Desk", w: 1.2, d: 0.6, h: 0.75, x: 4.6, y: 3.98, rot: Math.PI });
    expect(find(designCheck(ctx, [side]), "Desk: light").status).toBe("ok");
    const wardrobe = piece({ kind: "wardrobe", name: "Wardrobe", w: 1.0, d: 0.6, h: 2.0, x: RW - 0.31, y: 2.4, rot: Math.PI / 2 });
    const d = find(designCheck(ctx, [wardrobe]), "Daylight from the window");
    expect(d.status).toBe("mid");
    expect(d.detail).toContain("Wardrobe");
    expect(find(designCheck(ctx, []), "Daylight from the window").status).toBe("ok");
  });

  it("reports pieces in a door swing and an empty room", () => {
    const box = piece({ kind: "box", name: "Box", w: 0.4, d: 0.4, h: 0.4, x: 3.1, y: 3.9 });
    expect(find(designCheck(ctx, [box]), "Door swings").detail).toContain("Box");
    const empty = designCheck(ctx, []);
    expect(find(empty, "Bed").status).toBe("mid");
    expect(designScore(empty).total).toBe(empty.length);
  });

  it("is fast for 30 pieces and caches the reach map", () => {
    const ps: Placement[] = [wallBed()];
    for (let i = 0; i < 29; i++) ps.push(piece({ kind: i % 3 ? "box" : "lamp", w: 0.3, d: 0.3, h: 0.5, x: 3.2 + (i % 8) * 0.35, y: 1.6 + Math.floor(i / 8) * 0.6 }));
    const t0 = performance.now();
    designCheck(ctx, ps);
    const dt = performance.now() - t0;
    expect(dt).toBeLessThan(250); // ~7 ms locally; loose for CI
    expect(reachMap(ctx, ps)).toBe(reachMap(ctx, ps));
  });
});
