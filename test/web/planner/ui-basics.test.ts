// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildRoomContext, check } from "../../../src/web/planner/geometry.ts";
import { pipeAddModule, pipeMirror, pipeRemoveModule, setClothesLength, setRailHeight, setTeddyCfg, duplicate, furnitureColors, modelKey } from "../../../src/web/planner/ui/pieces.ts";
import { roomFacts } from "../../../src/web/planner/ui/roomFacts.ts";
import { joinWords, obstacleNames, statusLines } from "../../../src/web/planner/ui/status.ts";
import { layoutThumb } from "../../../src/web/planner/ui/thumbnail.ts";
import { UndoStack } from "../../../src/web/planner/ui/undo.ts";
import { cm, cmToM, degToRad, fromRoomCm, m2, radToDeg, toRoomCm, turn90 } from "../../../src/web/planner/ui/units.ts";
import { pipeModules } from "../../../src/web/planner/kinds/pipe.ts";
import { piece, RD, RW, zimmer1Plan } from "../fixtures/zimmer1-plan.ts";

describe("units", () => {
  it("converts metres and centimetres", () => {
    expect(cm(1.234)).toBe(123);
    expect(cm(0.005)).toBe(1);
    expect(cmToM("80")).toBe(0.8);
    expect(cmToM("72,5")).toBe(0.725);
    expect(cmToM(15)).toBe(0.15);
    expect(cmToM("abc")).toBeNull();
    expect(cmToM("")).toBeNull();
  });

  it("converts angles into 0..359 and [0, 2π)", () => {
    expect(radToDeg(Math.PI / 2)).toBe(90);
    expect(radToDeg(-Math.PI / 2)).toBe(270);
    expect(radToDeg(2 * Math.PI)).toBe(0);
    expect(degToRad(90)).toBeCloseTo(Math.PI / 2);
    expect(degToRad(-90)).toBeCloseTo((3 * Math.PI) / 2);
    expect(degToRad(450)).toBeCloseTo(Math.PI / 2);
    expect(turn90(0)).toBeCloseTo(Math.PI / 2);
    expect(turn90((3 * Math.PI) / 2)).toBeCloseTo(0);
  });

  it("shows positions relative to the room origin and reads them back", () => {
    expect(toRoomCm(10.5, 9.91)).toBe(59);
    expect(fromRoomCm("59", 9.91)).toBe(10.5);
    expect(fromRoomCm("12,34", 0)).toBe(0.123);
    expect(fromRoomCm("x", 1)).toBeNull();
    expect(m2(21.987)).toBe("22.0 m²");
  });
});

describe("UndoStack", () => {
  it("pops the last snapshot first", () => {
    const s = new UndoStack<number>();
    expect(s.canUndo).toBe(false);
    expect(s.pop()).toBeUndefined();
    s.push(1);
    s.push(2);
    expect(s.size).toBe(2);
    expect(s.pop()).toBe(2);
    expect(s.pop()).toBe(1);
    expect(s.canUndo).toBe(false);
  });

  it("keeps the last 60 steps by default and drops the oldest", () => {
    const s = new UndoStack<number>();
    for (let i = 0; i < 75; i++) s.push(i);
    expect(s.limit).toBe(60);
    expect(s.size).toBe(60);
    const out: number[] = [];
    for (let v = s.pop(); v !== undefined; v = s.pop()) out.push(v);
    expect(out[0]).toBe(74);
    expect(out.at(-1)).toBe(15);
  });

  it("clears", () => {
    const s = new UndoStack<string>(3);
    s.push("a");
    s.clear();
    expect(s.size).toBe(0);
  });
});

describe("layoutThumb", () => {
  const bed = piece({ kind: "bed", w: 1.4, d: 2, h: 0.4, x: 4, y: 3, color: "#123456" });
  const rug = piece({ kind: "rug", w: 2, d: 1.4, h: 0.01, x: 4, y: 1.5, color: "#aa0000" });
  const pipe = piece({ kind: "pipe", w: 0.8, d: 0.5, h: 2, x: 1, y: 0.5, color: "#ffffff" });

  it("frames the room with a margin and keeps its rectangles", () => {
    const t = layoutThumb(zimmer1Plan, "z1", [], []);
    const [x, y, w, h] = t.viewBox.split(" ").map(Number);
    expect(x).toBeCloseTo(-0.61 - 0.15);
    expect(y).toBeCloseTo(-0.15);
    expect(w).toBeCloseTo(RW + 0.61 + 0.3);
    expect(h).toBeCloseTo(RD + 0.3);
    expect(t.rects).toHaveLength(3);
    expect(t.pieces).toEqual([]);
  });

  it("shades the slope zone north of the flat ceiling", () => {
    const t = layoutThumb(zimmer1Plan, "z1", [], []);
    expect(t.slope.length).toBeGreaterThan(0);
    for (const s of t.slope) expect(s[1]).toBe(0);
  });

  it("draws solid fixtures only (not the skylight or light)", () => {
    const t = layoutThumb(zimmer1Plan, "z1", [], []);
    const fills = t.fixtures.map((f) => f.fill);
    expect(fills).toContain("#b8743a"); // post
    expect(fills).toContain("#e0a060"); // counter
    expect(t.fixtures).toHaveLength(4); // post, counter, radiator, shelf
  });

  it("draws pieces as turned rectangles with kind colours", () => {
    const turned = { ...bed, rot: Math.PI / 2 };
    const t = layoutThumb(zimmer1Plan, "z1", [turned, rug, pipe], []);
    const [b, r, p] = t.pieces;
    expect(b!.fill).toBe("#ffffff");
    expect(b!.pillow).toBeDefined();
    expect(r!.opacity).toBe(0.55);
    expect(r!.fill).toBe("#aa0000");
    expect(p!.fill).toBe("#3a3a3a");
    const xs = b!.points.split(" ").map((s) => Number(s.split(",")[0]));
    // Turned 90°: the 2 m length runs along x.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2);
  });

  it("shows doors in use and hides closed ones", () => {
    expect(layoutThumb(zimmer1Plan, "z1", [], []).doors).toHaveLength(2);
    const t = layoutThumb(zimmer1Plan, "z1", [], ["door-w"]);
    expect(t.doors).toHaveLength(1);
    const [x1, y1, x2, y2] = t.doors[0]!;
    expect(x1).toBeCloseTo(x2); // the east door is on a north-south wall
    expect([y1, y2]).toEqual([3.28, 4.1]);
  });
});

describe("status lines and room facts", () => {
  const ctx = buildRoomContext(zimmer1Plan, "z1", []);

  it("joins words", () => {
    expect(joinWords(["a"], "or")).toBe("a");
    expect(joinWords(["a", "b", "c"], "or")).toBe("a, b or c");
    expect(joinWords([], "and")).toBe("");
  });

  it("names the room's floor-blocking fixtures", () => {
    const names = obstacleNames(ctx);
    expect(names).toContain("the post");
    expect(names).toContain("the Wäscheabwurf counter");
    expect(names.length).toBeLessThanOrEqual(3);
  });

  it("says a free piece fits and clears both doors", () => {
    const p = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 4.5, y: 2 });
    const lines = statusLines(ctx, p, check(ctx, [p], p));
    expect(lines.every((l) => l.level === "ok")).toBe(true);
    expect(lines.map((l) => l.text)).toContain("Clear of both door swings");
  });

  it("flags a piece that runs into a wall and is too tall", () => {
    const p = piece({ kind: "box", w: 0.5, d: 0.5, h: 2.4, x: 3, y: 0.1 });
    const lines = statusLines(ctx, p, check(ctx, [p], p));
    expect(lines.filter((l) => l.level === "bad").map((l) => l.text)).toEqual([
      expect.stringMatching(/^Runs into a wall, the post/),
      expect.stringMatching(/^Too tall here/),
    ]);
  });

  it("lists the room facts for a gable room", () => {
    const facts = Object.fromEntries(roomFacts(zimmer1Plan, "z1").map((f) => [f.label, f.value]));
    expect(facts["Floor area"]).toMatch(/ m²$/);
    expect(facts["Flat ceiling"]).toBe("2.63 m");
    expect(facts["Kneewall (north)"]).toBe("1.55 m");
    expect(facts["Kneewall (south)"]).toBeUndefined();
    expect(facts["Roof pitch"]).toBe("38°");
  });
});

describe("piece helpers", () => {
  it("edits pipe modules and keeps the width in step", () => {
    const p = piece({ kind: "pipe", w: 0.8, d: 0.5, h: 2, x: 1, y: 1, params: { mods: ["hang"], mw: 0.8 } });
    const two = pipeAddModule(p, "shelf");
    expect(pipeModules(two.params)).toEqual(["hang", "shelf"]);
    expect(two.w).toBeGreaterThan(p.w);
    expect(pipeModules(pipeMirror(two).params)).toEqual(["shelf", "hang"]);
    const back = pipeRemoveModule(two, 1);
    expect(pipeModules(back.params)).toEqual(["hang"]);
    expect(back.w).toBeCloseTo(p.w);
  });

  it("sets rail height and clothes length", () => {
    const r = piece({ kind: "crail", w: 0.5, d: 1, h: 1.1, x: 1, y: 1, z: 0.6 });
    expect(setRailHeight(r, 1.8).z).toBeCloseTo(0.7);
    const c = setClothesLength(r, 0.6, 1.3);
    expect(c.h).toBeCloseTo(1.3);
    expect(c.z + c.h).toBeCloseTo(1.7); // the rail stays where it was
  });

  it("switches a Teddy between sofa and bed, keeping the back edge", () => {
    const t = piece({ kind: "sofa", w: 2, d: 1, h: 0.7, x: 3, y: 2, style: "teddy" } as never);
    const bed = setTeddyCfg(t, "bed");
    expect(bed.d).toBeCloseTo(2);
    expect(bed.y - bed.d / 2).toBeCloseTo(t.y - t.d / 2);
    const sofa = setTeddyCfg(bed, "sofa");
    expect(sofa.d).toBeCloseTo(1);
    expect(sofa.y).toBeCloseTo(t.y);
  });

  it("duplicates with a new id, offset", () => {
    const p = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 2, y: 2 });
    const d = duplicate(p);
    expect(d.id).not.toBe(p.id);
    expect(d.x).toBeCloseTo(2.25);
    expect(d.y).toBeCloseTo(2.25);
  });

  it("makes model keys and colour lists", () => {
    expect(modelKey("Pappbett 2.0 140×200!")).toMatch(/^[a-z0-9-]+$/);
    expect(furnitureColors([{ name: "A", color: "#ABCDEF" }, { name: "B", color: "#abcdef" }])).toHaveLength(1);
  });
});
