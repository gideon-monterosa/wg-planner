import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Layout, Placement } from "../../../src/shared/plan.ts";
import RoomPlanner from "../../../src/web/pages/plan/RoomPlanner.tsx";
import { piece } from "../fixtures/zimmer1-plan.ts";
import { FLOOR, renderAt, ROOMS, stubApi } from "../plan/helpers.tsx";

// jsdom has no WebGL: a controller that records what the page tells it.
const scene = vi.hoisted(() => ({ on: {} as Record<string, (v: unknown) => void>, insets: [] as unknown[] }));
vi.mock("../../../src/web/planner/scene/controller.ts", () => ({
  PlannerController: class {
    canvas = document.createElement("canvas");
    private measuring = false;
    on(event: string, fn: (v: unknown) => void) {
      scene.on[event] = fn;
      return () => {};
    }
    setInsets(i: unknown) {
      scene.insets.push(i);
    }
    toggleMeasure() {
      this.measuring = !this.measuring;
      scene.on.measure?.(this.measuring);
      return this.measuring;
    }
    planView() {
      return null;
    }
    setPlan() {}
    setPlacements() {}
    setClosedDoors() {}
    setSelected() {}
    setMode() {}
    setShow() {}
    setShapeEditing() {}
    clearMeasure() {}
    fit() {}
    dispose() {}
  },
}));

// The helpers' door opens into the neighbouring room: turn it into this one.
const floor = structuredClone(FLOOR);
for (const o of floor.plan.walls[0]!.openings) if (o.kind === "door") o.swing = -1;

const desk: Placement = piece({ kind: "desk", name: "Desk", w: 1.2, d: 0.6, h: 0.74, x: 2, y: 1.5 });
const layout: Layout = { id: 7, roomId: 10, name: "Mine", ownerPersonId: null, isActive: true, placements: [desk], closedDoors: [], version: 1, updatedAt: "2026-12-01 10:00:00", updatedBy: null };

async function setup({ wide = false } = {}) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: wide && q === "(min-width: 768px)", addEventListener() {}, removeEventListener() {} }));
  stubApi({ "GET /api/floors": [floor], "GET /api/rooms": ROOMS, "GET /api/furniture": [], "GET /api/people": [], "GET /api/rooms/10/layouts": [layout] });
  renderAt("/plan/room/10", <RoomPlanner roomId={10} />);
  const panel = await screen.findByLabelText("Planner panel");
  // The layout is there once its piece is listed.
  await waitFor(() => expect(within(panel).getByText("Desk", { selector: "li span" })).toBeInTheDocument());
  return panel;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

const click = (name: string, role = "button") => fireEvent.click(screen.getByRole(role, { name }));

it("opens at peek; tabs and the handle raise the sheet", async () => {
  const panel = await setup();
  expect(panel).toHaveAttribute("data-stop", "peek");
  click("Layouts", "tab");
  expect(panel).toHaveAttribute("data-stop", "half");
  expect(screen.getByRole("tab", { name: "Layouts" })).toHaveAttribute("aria-selected", "true");
  const handle = screen.getByRole("button", { name: "Close the panel" });
  expect(handle).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(handle);
  expect(panel).toHaveAttribute("data-stop", "peek");
  fireEvent.keyDown(handle, { key: "ArrowUp" });
  fireEvent.keyDown(handle, { key: "ArrowUp" });
  expect(panel).toHaveAttribute("data-stop", "full");
});

it("swaps the tabs for the piece's bar without raising the sheet; Edit does, Done goes back", async () => {
  const panel = await setup();
  act(() => scene.on.select!(desk.id));
  expect(panel).toHaveAttribute("data-stop", "peek");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(within(panel).getByRole("heading", { name: "Desk" })).toBeInTheDocument();
  click("Edit");
  expect(panel).toHaveAttribute("data-stop", "half");
  expect(screen.getByLabelText("Width cm")).toHaveValue(120);
  click("Done");
  expect(panel).toHaveAttribute("data-stop", "peek");
  expect(screen.getAllByRole("tab")).toHaveLength(4);
});

it("drops to peek with the new piece selected after placing, and Undo brings a deleted piece back", async () => {
  const panel = await setup();
  click("Furnish", "tab");
  fireEvent.click(screen.getByText("Armchair").closest("button")!);
  expect(panel).toHaveAttribute("data-stop", "peek");
  expect(within(panel).getByRole("heading", { name: "Armchair" })).toBeInTheDocument();
  click("Delete");
  expect(screen.getAllByRole("tab")).toHaveLength(4);
  expect(within(panel).queryByText("Armchair", { selector: "li span" })).toBeNull();
  click("Undo");
  expect(within(panel).getByText("Armchair", { selector: "li span" })).toBeInTheDocument();
});

it("walks with nothing selected and the sheet at peek", async () => {
  const panel = await setup();
  act(() => scene.on.select!(desk.id));
  click("Edit");
  click("Walk");
  expect(panel).toHaveAttribute("data-stop", "peek");
  expect(screen.getAllByRole("tab")).toHaveLength(4);
  expect(screen.queryByRole("button", { name: "Measure" })).toBeNull();
});

it("shows a mode's hint only the first time, and the measure hint always", async () => {
  await setup();
  expect(screen.getByText(/Tap a piece to select it, then drag it/)).toBeInTheDocument();
  click("3D");
  expect(screen.getByText(/Drag to look around/)).toBeInTheDocument();
  click("Plan");
  expect(screen.queryByText(/then drag it/)).toBeNull();
  for (let i = 0; i < 2; i++) {
    click("Measure");
    expect(screen.getByText("Tap two points on the floor to measure")).toBeInTheDocument();
    click("Measure");
    expect(screen.queryByText("Tap two points on the floor to measure")).toBeNull();
  }
});

it("uses a side panel from 768 px, with the editor right below the piece's bar", async () => {
  const panel = await setup({ wide: true });
  expect(panel.tagName).toBe("ASIDE");
  expect(screen.queryByRole("button", { name: "Open the panel" })).toBeNull();
  act(() => scene.on.select!(desk.id));
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  expect(screen.getByLabelText("Depth cm")).toHaveValue(60);
  expect(scene.insets.at(-1)).toMatchObject({ bottom: 0 });
});

it("closes a door in the Room tab", async () => {
  await setup();
  click("Room", "tab");
  const closed = screen.getAllByRole("button", { name: "Closed" })[0]!;
  expect(closed).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(closed);
  expect(closed).toHaveAttribute("aria-pressed", "true");
});
