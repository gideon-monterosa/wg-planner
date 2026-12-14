// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Rect } from "../../../src/shared/plan.ts";
import { fitRoomLabel, type LabelRequest } from "../../../src/web/pages/plan/roomLabel.ts";

const overlap = (a: Rect, b: Rect) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-6 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-6;
const boxOf = (f: { x: number; y: number; w: number; h: number }): Rect => [f.x - f.w / 2, f.y - f.h / 2, f.x + f.w / 2, f.y + f.h / 2];
const ask = (over: Partial<LabelRequest>): LabelRequest => ({ name: "Bad", details: ["9 m²"], rects: [[0, 0, 4, 3]], obstacles: [], sizes: [0.6, 0.5], detailSize: 0.5, ...over });

describe("fitRoomLabel", () => {
  it("centres a label that fits, with the details", () => {
    expect(fitRoomLabel(ask({}))).toMatchObject({ x: 2, y: 1.5, lines: ["Bad"], detail: "9 m²", size: 0.6, turned: false });
  });

  it("wraps a long name to two lines", () => {
    expect(fitRoomLabel(ask({ name: "Gideon's Zimmer", rects: [[0, 0, 3.5, 4]] })).lines).toEqual(["Gideon's", "Zimmer"]);
  });

  it("moves out of the way of a skylight", () => {
    const skylight: Rect = [1.5, 1.2, 2.5, 2.8];
    expect(overlap(boxOf(fitRoomLabel(ask({ details: [], obstacles: [skylight] }))), skylight)).toBe(false);
  });

  it("turns the label in a narrow, tall room and cuts a name that fits nowhere", () => {
    expect(fitRoomLabel(ask({ name: "Balkon", rects: [[0, 0, 1.2, 10]] }))).toMatchObject({ turned: true, lines: ["Balkon"] });
    expect(fitRoomLabel(ask({ name: "Abstellkammer", rects: [[0, 0, 1, 1]] })).lines[0]).toMatch(/…$/);
  });

  it("keeps every label of our floor inside its room and clear of fixtures on a 382 px phone", () => {
    const file = JSON.parse(readFileSync("data/plan/floor-1.json", "utf8"));
    const plan = (file.plan ?? file) as { rooms: { roomName: string; rects: Rect[] }[]; fixtures: { kind: string; rect: Rect }[]; walls: { rect: Rect }[] };
    const px = 16.8 / 332;
    const obstacles = [...plan.fixtures.filter((f) => f.kind !== "light"), ...plan.walls].map((f) => f.rect);
    for (const r of plan.rooms) {
      const fit = fitRoomLabel({ name: r.roomName, details: ["Gideon · 22.0 m²", "22.0 m²"], rects: r.rects, obstacles, sizes: [12 * px, 11 * px, 10 * px], detailSize: 10 * px });
      const box = boxOf(fit);
      expect(obstacles.filter((o) => overlap(box, o)), r.roomName).toEqual([]);
      const inside = r.rects.reduce((sum, q) => sum + Math.max(0, Math.min(box[2], q[2]) - Math.max(box[0], q[0])) * Math.max(0, Math.min(box[3], q[3]) - Math.max(box[1], q[1])), 0);
      expect(inside, r.roomName).toBeCloseTo(fit.w * fit.h, 5);
      expect(fit.lines.join(" "), r.roomName).toBe(r.roomName);
      expect(fit.size, r.roomName).toBeGreaterThanOrEqual(11 * px);
    }
  });
});
