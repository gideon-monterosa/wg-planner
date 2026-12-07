// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Layout, Placement } from "../../../src/shared/plan.ts";
import { Autosaver, type SaveStatus } from "../../../src/web/planner/ui/autosave.ts";
import { LayoutSession, type SessionApi } from "../../../src/web/planner/ui/layoutSession.ts";
import { piece } from "../fixtures/zimmer1-plan.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function saver(save = vi.fn(async (_v: number) => "saved" as const)) {
  const statuses: SaveStatus[] = [];
  const s = new Autosaver<number>({ save, delay: 1000, onStatus: (st) => statuses.push(st) });
  return { s, save, statuses };
}

describe("Autosaver", () => {
  it("saves the latest value once, 1 s after the last change", async () => {
    const { s, save, statuses } = saver();
    s.change(1);
    await vi.advanceTimersByTimeAsync(600);
    s.change(2);
    await vi.advanceTimersByTimeAsync(600);
    s.change(3);
    expect(save).not.toHaveBeenCalled();
    expect(s.status).toBe("pending");
    expect(s.hasUnsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(3);
    expect(s.status).toBe("saved");
    expect(s.hasUnsaved).toBe(false);
    expect(statuses).toEqual(["pending", "saving", "saved"]);
  });

  it("doesn't save while held (a drag) and restarts the delay on release", async () => {
    const { s, save } = saver();
    s.change(1);
    s.hold(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    s.hold(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledWith(1);
  });

  it("runs one save at a time and saves again for a change made meanwhile", async () => {
    let release!: () => void;
    const save = vi.fn((_v: number) => new Promise<"saved">((r) => (release = () => r("saved"))));
    const { s } = saver(save);
    s.change(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.status).toBe("saving");
    s.change(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(2);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.status).toBe("saved");
  });

  it("stops on a conflict until resumed", async () => {
    const save = vi.fn(async (_v: number): Promise<"saved" | "conflict"> => "conflict");
    const { s } = saver(save as never);
    s.change(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.status).toBe("conflict");
    s.change(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
    save.mockResolvedValue("saved");
    s.resume(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenLastCalledWith(2);
    expect(s.status).toBe("saved");
  });

  it("drops the unsaved value when resumed without keeping it", async () => {
    const save = vi.fn(async (_v: number): Promise<"saved" | "conflict"> => "conflict");
    const { s } = saver(save as never);
    s.change(1);
    await vi.advanceTimersByTimeAsync(1000);
    s.resume(false);
    expect(s.status).toBe("idle");
    expect(s.hasUnsaved).toBe(false);
  });

  it("reports errors and keeps the value unsaved", async () => {
    const { s } = saver(vi.fn(async () => Promise.reject(new Error("offline"))) as never);
    s.change(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.status).toBe("error");
    expect(s.hasUnsaved).toBe(true);
  });

  it("flushes right away", async () => {
    const { s, save } = saver();
    s.change(7);
    await s.flush();
    expect(save).toHaveBeenCalledWith(7);
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

const layout = (o: Partial<Layout> = {}): Layout => ({
  id: 10,
  roomId: 5,
  name: "Start",
  ownerPersonId: null,
  isActive: true,
  placements: [],
  closedDoors: [],
  version: 1,
  updatedAt: "",
  updatedBy: null,
  ...o,
});

class Conflict extends Error {
  readonly current: Layout;
  constructor(current: Layout) {
    super("conflict");
    this.current = current;
  }
}

function session() {
  const s = new LayoutSession(5);
  const api = {
    save: vi.fn<SessionApi["save"]>(async (i) => layout({ id: i.id, placements: i.placements, closedDoors: i.closedDoors, version: i.version + 1 })),
    create: vi.fn<SessionApi["create"]>(async (i) => layout({ id: 99, name: i.name, placements: i.placements, version: 1 })),
    conflictOf: (err: unknown) => (err instanceof Conflict ? err.current : undefined),
  };
  s.setApi(api);
  return { s, api };
}

describe("LayoutSession", () => {
  const a: Placement = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 1, y: 1 });
  const b: Placement = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 2, y: 2 });

  it("loads the active layout and saves changes with its version", async () => {
    const { s, api } = session();
    s.sync([layout({ id: 3, isActive: false }), layout({ placements: [a] })]);
    expect(s.getState().doc.placements).toEqual([a]);
    s.commit({ placements: [a, b], closedDoors: [] });
    expect(s.getState().canUndo).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledWith({ id: 10, placements: [a, b], closedDoors: [], version: 1 });
    expect(s.version).toBe(2);
    expect(s.getState().status).toBe("saved");
  });

  it("creates “My layout” on the first change in a room without layouts", async () => {
    const { s, api } = session();
    s.sync([]);
    s.commit({ placements: [a], closedDoors: [] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.create).toHaveBeenCalledWith({ roomId: 5, name: "My layout", placements: [a], closedDoors: [] });
    expect(s.layoutId).toBe(99);
    s.commit({ placements: [a, b], closedDoors: [] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ id: 99, version: 1 }));
  });

  it("undoes step by step and saves the undone state", async () => {
    const { s, api } = session();
    s.sync([layout()]);
    s.commit({ placements: [a], closedDoors: [] });
    s.commit({ placements: [a, b], closedDoors: [] });
    s.undo();
    expect(s.getState().doc.placements).toEqual([a]);
    s.undo();
    expect(s.getState().doc.placements).toEqual([]);
    expect(s.getState().canUndo).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ placements: [] }));
  });

  it("adopts a newer server version only when nothing is unsaved", async () => {
    const { s } = session();
    s.sync([layout({ placements: [a] })]);
    s.sync([layout({ placements: [b], version: 2 })]);
    expect(s.getState().doc.placements).toEqual([b]);
    s.commit({ placements: [a, b], closedDoors: [] });
    s.sync([layout({ placements: [], version: 3 })]);
    expect(s.getState().doc.placements).toEqual([a, b]);
  });

  it("shows a 409 as a conflict: reload theirs or keep mine", async () => {
    const { s, api } = session();
    s.sync([layout()]);
    const theirs = layout({ placements: [b], version: 4 });
    api.save.mockRejectedValueOnce(new Conflict(theirs));
    s.commit({ placements: [a], closedDoors: [] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.getState().status).toBe("conflict");
    expect(s.getState().conflict).toEqual(theirs);

    s.keepMine();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.save).toHaveBeenLastCalledWith({ id: 10, placements: [a], closedDoors: [], version: 4 });
    expect(s.getState().conflict).toBeNull();
    expect(s.getState().status).toBe("saved");
  });

  it("reloads theirs after a conflict without saving", async () => {
    const { s, api } = session();
    s.sync([layout()]);
    const theirs = layout({ placements: [b], version: 4 });
    api.save.mockRejectedValueOnce(new Conflict(theirs));
    s.commit({ placements: [a], closedDoors: [] });
    await vi.advanceTimersByTimeAsync(1000);
    s.reloadTheirs();
    expect(s.getState().doc.placements).toEqual([b]);
    expect(s.version).toBe(4);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it("switching the active layout clears undo and loads it", () => {
    const { s } = session();
    s.sync([layout({ placements: [a] })]);
    s.commit({ placements: [], closedDoors: [] });
    s.sync([layout({ isActive: false }), layout({ id: 11, placements: [b] })]);
    expect(s.layoutId).toBe(11);
    expect(s.getState().doc.placements).toEqual([b]);
    expect(s.getState().canUndo).toBe(false);
  });
});
