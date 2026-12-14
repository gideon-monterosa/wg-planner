// @vitest-environment node
import { describe, expect, it } from "vitest";
import { releaseVelocity, settleStop, sheetHeights, stepStop, tapStop } from "../../../src/web/planner/ui/sheet.ts";

describe("bottom sheet stops", () => {
  const h = sheetHeights(524, 70); // folded iPhone Duo below the app bar

  it("sizes the stops from the container", () => {
    expect(h).toEqual({ peek: 70, half: 262, full: 482 });
    // A tall header still leaves some content at half, and no stop is taller than full.
    expect(sheetHeights(300, 120)).toEqual({ peek: 120, half: 240, full: 276 });
    expect(sheetHeights(100, 120)).toEqual({ peek: 120, half: 120, full: 120 });
  });

  it("settles a slow drag on the nearest stop", () => {
    expect(settleStop(100, 0, h)).toBe("peek");
    expect(settleStop(200, 0.1, h)).toBe("half");
    expect(settleStop(400, -0.1, h)).toBe("full");
  });

  it("moves on to the next stop on a fling", () => {
    expect(settleStop(90, 1, h)).toBe("half");
    expect(settleStop(280, 1, h)).toBe("full");
    expect(settleStop(250, -1, h)).toBe("peek");
    expect(settleStop(460, -1, h)).toBe("half");
    expect(settleStop(482, 2, h)).toBe("full");
    expect(settleStop(70, -2, h)).toBe("peek");
  });

  it("toggles peek and half on a tap, and steps with the arrow keys", () => {
    expect([tapStop("peek"), tapStop("half"), tapStop("full")]).toEqual(["half", "peek", "half"]);
    expect([stepStop("peek", 1), stepStop("half", 1), stepStop("full", 1)]).toEqual(["half", "full", "full"]);
    expect([stepStop("peek", -1), stepStop("full", -1)]).toEqual(["peek", "half"]);
  });

  it("measures the release speed over the last 100 ms, upwards positive", () => {
    expect(releaseVelocity([{ t: 0, y: 500 }, { t: 950, y: 400 }, { t: 1000, y: 350 }], 1000)).toBe(1);
    expect(releaseVelocity([{ t: 0, y: 300 }, { t: 50, y: 400 }], 60)).toBe(-2);
    expect(releaseVelocity([{ t: 0, y: 500 }, { t: 50, y: 300 }], 400)).toBe(0); // held still before letting go
    expect(releaseVelocity([], 0)).toBe(0);
  });
});
