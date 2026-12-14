// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Rect } from "../../../src/shared/plan.ts";
import { COMPACT_MARGINS, declutter, distToPolygon, fitPlan, type LabelBox, nameFits, WIDE_MARGINS } from "../../../src/web/planner/scene/viewLayout.ts";

const ROOM: Rect = [-0.61, 0, 6.17, 4.28]; // 6.78 × 4.28 m

describe("fitPlan", () => {
  it("fills a phone's width with the room, total dimensions inside", () => {
    const f = fitPlan(ROOM, 382, 524, { top: 60, bottom: 60 }, COMPACT_MARGINS);
    const px = (x: number) => (x - f.x) / f.perPx;
    const py = (y: number) => (y - f.y) / f.perPx;
    expect(px(ROOM[2]) - px(ROOM[0])).toBeGreaterThanOrEqual(300);
    expect(px(ROOM[0])).toBeGreaterThan(0);
    // The dimension labels' centres (0.45 m east, 0.5 m north of the room), with half a label of air.
    expect(px(ROOM[2] + 0.45)).toBeLessThanOrEqual(382 - 10);
    expect(py(ROOM[1] - 0.5)).toBeGreaterThanOrEqual(60 + 10);
    expect(py(ROOM[3])).toBeLessThan(524 - 60);
  });

  it("is limited by the height between the insets, and centres the room there", () => {
    const f = fitPlan(ROOM, 1000, 500, { top: 100, bottom: 0 }, WIDE_MARGINS);
    expect(f.perPx).toBeCloseTo((4.28 + 2.6) / 400);
    expect((2.14 - f.y) / f.perPx).toBeCloseTo(300);
    expect((2.78 - f.x) / f.perPx).toBeCloseTo(500);
  });
});

describe("declutter", () => {
  const box = (x: number, y: number, priority: number, w = 40, h = 16): LabelBox => ({ x, y, w, h, priority });
  const area: Rect = [0, 50, 300, 400];

  it("hides the less important of two overlapping labels, whatever their order", () => {
    expect(declutter([box(100, 100, 4), box(120, 105, 1)], area)).toEqual([false, true]);
    expect(declutter([box(100, 100, 1), box(120, 105, 4)], area)).toEqual([true, false]);
    expect(declutter([box(100, 100, 3), box(120, 105, 3)], area)).toEqual([true, false]);
  });

  it("shows a label whose only rival is itself hidden", () => {
    expect(declutter([box(100, 100, 1), box(130, 100, 2), box(160, 100, 3)], area)).toEqual([true, false, true]);
  });

  it("keeps a gap, and drops labels outside the visible area", () => {
    expect(declutter([box(100, 100, 1), box(141, 100, 2)], area)).toEqual([true, false]);
    expect(declutter([box(100, 100, 1), box(142, 100, 2)], area)).toEqual([true, true]);
    expect(declutter([box(100, 55, 1), box(290, 100, 1), box(100, 395, 1), box(100, 58, 1)], area)).toEqual([false, false, false, true]);
  });
});

it("nameFits lets a name stick out a little", () => {
  expect(nameFits(60, 45)).toBe(true);
  expect(nameFits(45, 14)).toBe(false);
});

it("distToPolygon is 0 inside and the distance to the nearest edge outside", () => {
  const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  expect(distToPolygon(5, 5, sq)).toBe(0);
  expect(distToPolygon(15, 5, sq)).toBe(5);
  expect(distToPolygon(13, 14, sq)).toBe(5);
});
