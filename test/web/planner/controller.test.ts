import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlannerController } from "../../../src/web/planner/scene/controller.ts";
import { piece, zimmer1Plan } from "../fixtures/zimmer1-plan.ts";

// jsdom has no WebGL: everything but the drawing itself runs for real.
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  class WebGLRenderer {
    domElement = document.createElement("canvas");
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  }
  return { ...three, WebGLRenderer };
});

const W = 382;
const H = 524;
let size = { w: W, h: H };
let resized: () => void = () => {};
let c: PlannerController;
let select: ReturnType<typeof vi.fn<(id: string | null) => void>>;
let change: ReturnType<typeof vi.fn<(placements: unknown, id: string) => void>>;

const lamp = piece({ id: "lamp", kind: "lamp", w: 0.2, d: 0.2, h: 1.5, x: 4, y: 2 });
const bed = piece({ id: "bed", kind: "bed", w: 1.4, d: 2, h: 0.5, x: 1, y: 1.3 });

beforeEach(() => {
  size = { w: W, h: H };
  vi.stubGlobal("ResizeObserver", class {
    constructor(fn: () => void) { resized = fn; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const box = document.createElement("div");
  Object.defineProperty(box, "clientWidth", { get: () => size.w });
  Object.defineProperty(box, "clientHeight", { get: () => size.h });
  document.body.append(box);
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
  c = new PlannerController(box, { plan: zimmer1Plan, roomKey: "z1", placements: [bed, lamp], closedDoors: [] });
  const cv = c.canvas;
  cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: size.w, height: size.h }) as DOMRect;
  Object.defineProperty(cv, "clientWidth", { get: () => size.w });
  Object.defineProperty(cv, "clientHeight", { get: () => size.h });
  c.setInsets({ top: 60, bottom: 60 });
  select = vi.fn();
  change = vi.fn();
  c.on("select", select);
  c.on("change", change);
});

afterEach(() => {
  c.dispose();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** Plan → canvas px. */
const at = (x: number, y: number): [number, number] => {
  const v = c.planView()!;
  return [v.sx * x + v.tx, v.sy * y + v.ty];
};
const fire = (type: string, [clientX, clientY]: [number, number], pointerId = 1, pointerType = "touch") =>
  c.canvas.dispatchEvent(new PointerEvent(type, { clientX, clientY, pointerId, pointerType, isPrimary: pointerId === 1, button: 0, bubbles: true }));
const off = ([x, y]: [number, number], dx: number, dy = 0): [number, number] => [x + dx, y + dy];
const pinch = (from: number, to: number) => {
  fire("pointerdown", [190 - from, 250], 1);
  fire("pointerdown", [190 + from, 250], 2);
  fire("pointermove", [190 - to, 250], 1);
  fire("pointermove", [190 + to, 250], 2);
  fire("pointerup", [190 - to, 250], 1);
  fire("pointerup", [190 + to, 250], 2);
};

describe("plan view fit", () => {
  it("draws the room at least 300 px wide on a folded phone", () => {
    expect(at(6.17, 0)[0] - at(-0.61, 0)[0]).toBeGreaterThanOrEqual(300);
  });

  it("refits on new insets, but keeps a view the user has zoomed", () => {
    const before = at(3, 2);
    c.setInsets({ top: 60, bottom: 262 });
    expect(at(3, 2)[1]).toBeLessThan(before[1]);
    c.setInsets({ top: 60, bottom: 60 });
    pinch(40, 80);
    const v = c.planView()!;
    c.setInsets({ top: 60, bottom: 262 });
    const w = c.planView()!;
    for (const k of ["sx", "sy", "tx", "ty"] as const) expect(w[k]).toBeCloseTo(v[k], 3);
    c.fit();
    expect(c.planView()!.sx).toBeLessThan(v.sx);
  });

  it("keeps scale and middle of a zoomed view when the canvas is resized", () => {
    pinch(40, 80);
    const v = c.planView()!;
    const mid = [(W / 2 - v.tx) / v.sx, (H / 2 - v.ty) / v.sy] as const;
    size = { w: 900, h: 500 };
    resized();
    expect(c.planView()!.sx).toBeCloseTo(v.sx, 3);
    expect(at(...mid)[0]).toBeCloseTo(450, 1);
    expect(at(...mid)[1]).toBeCloseTo(250, 1);
  });
});

describe("touch", () => {
  const edge = () => at(4.1, 2); // the lamp's east edge

  it("picks a piece near the finger, but not for a mouse or further away", () => {
    for (const [dx, type] of [[30, "touch"], [12, "mouse"]] as const) {
      fire("pointerdown", off(edge(), dx), 1, type);
      fire("pointerup", off(edge(), dx), 1, type);
      expect(select).not.toHaveBeenCalled();
    }
    fire("pointerdown", off(edge(), 12));
    fire("pointerup", off(edge(), 12));
    expect(select).toHaveBeenCalledWith("lamp");
  });

  it("moves the selected piece from beside it, and leaves the view alone", () => {
    c.setSelected("lamp");
    const v = c.planView()!;
    const s = off(edge(), 12);
    fire("pointerdown", s);
    fire("pointermove", off(s, 5));
    fire("pointermove", off(s, 10));
    fire("pointermove", off(s, 10 + v.sx * 0.5));
    fire("pointerup", off(s, 10 + v.sx * 0.5));
    expect(change).toHaveBeenCalledOnce();
    const moved = (change.mock.calls[0]![0] as { id: string; x: number; y: number }[]).find((p) => p.id === "lamp")!;
    expect(moved.x).toBeCloseTo(4.5, 2);
    expect(moved.y).toBeCloseTo(2, 2);
    expect(c.planView()).toEqual(v);
    expect(select).not.toHaveBeenCalled();
  });

  it("doesn't move or deselect on a wobbly tap", () => {
    c.setSelected("lamp");
    fire("pointerdown", edge());
    fire("pointermove", off(edge(), 4));
    fire("pointerup", off(edge(), 4));
    expect(change).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("turns a drag into a pinch when a second finger comes down", () => {
    c.setSelected("lamp");
    const drag = vi.fn();
    c.on("drag", drag);
    const v = c.planView()!;
    const s = at(4, 2);
    fire("pointerdown", s);
    fire("pointermove", off(s, 10));
    fire("pointermove", off(s, 40));
    expect(drag).toHaveBeenLastCalledWith(true);
    fire("pointerdown", off(s, -60), 2);
    expect(drag).toHaveBeenLastCalledWith(false);
    fire("pointermove", off(s, 80), 1);
    fire("pointerup", off(s, 80), 1);
    fire("pointerup", off(s, -60), 2);
    expect(c.planView()!.sx).toBeGreaterThan(v.sx * 1.2);
    expect(change).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("measures on taps, not on a pinch", () => {
    c.toggleMeasure();
    pinch(40, 60);
    const ms = () => [...document.querySelectorAll("div")].filter((d) => /^\d+ cm$/.test(d.textContent ?? "") && !d.children.length).map((d) => d.textContent);
    for (const p of [[1, 1], [3, 1]] as const) {
      fire("pointerdown", at(...p));
      fire("pointerup", at(...p));
    }
    expect(ms()).toEqual(["200 cm"]);
  });
});
