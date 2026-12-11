import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FloorPlan } from "../../../src/shared/plan";
import RoomSettings from "../../../src/web/planner/ui/RoomSettings";
import { FLOOR, PEOPLE, PLAN, ROOMS, renderAt, stubApi } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const base = { "GET /api/floors": [FLOOR], "GET /api/rooms": ROOMS, "GET /api/people": PEOPLE };

it("renames the room and sets its owner through the room API", async () => {
  const calls = stubApi({ ...base, "PATCH /api/rooms/11": (b) => ({ body: { ...ROOMS[1], ...(b as object) } }) });
  renderAt("/plan/room/11", <RoomSettings roomId={11} floorId={1} />);
  const name = await screen.findByLabelText("Name");
  expect(name).toHaveValue("Kind 2");
  fireEvent.change(name, { target: { value: "Gästezimmer" } });
  fireEvent.blur(name);
  fireEvent.change(screen.getByLabelText("Owner"), { target: { value: "2" } });
  await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2));
  expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ name: "Gästezimmer" }, { personId: 2 }]);
});

it("offers only rooms that aren't on a plan for linking", async () => {
  stubApi(base);
  renderAt("/plan/room/11", <RoomSettings roomId={11} floorId={1} />);
  const select = await screen.findByLabelText("Show another room here");
  expect(Array.from((select as HTMLSelectElement).options).slice(1).map((o) => o.text)).toEqual(["Manu's Zimmer", "Keller"]);
});

const relinked = (plan: FloorPlan) => plan.rooms.map((r) => [r.key, r.roomId]);

it("links the plan room to another app room and opens it", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const calls = stubApi({ ...base, "PUT /api/floors/1/plan": (b) => ({ body: { ...FLOOR, ...(b as object), version: 4 } }) });
  const loc = renderAt("/plan/room/11", <RoomSettings roomId={11} floorId={1} />);
  const select = await screen.findByLabelText("Show another room here");
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.change(select, { target: { value: "12" } });
  await waitFor(() => expect(loc.history?.at(-1)).toBe("/plan/room/12"));
  const put = calls.filter((c) => c.method === "PUT");
  expect(put).toHaveLength(1);
  const body = put[0].body as { plan: FloorPlan; version: number };
  expect(body.version).toBe(3);
  expect(relinked(body.plan)).toEqual([["z1", 10], ["kind2", 12], ["halle", null]]);
  expect(body.plan.walls).toEqual(PLAN.walls);
});

it("retries once on top of the server's version after a conflict", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const theirs = { ...FLOOR, version: 7, plan: { ...PLAN, fixtures: [] } };
  let n = 0;
  const calls = stubApi({
    ...base,
    "PUT /api/floors/1/plan": (b) =>
      n++ === 0
        ? { status: 409, body: { error: "conflict", current: theirs } }
        : { body: { ...theirs, ...(b as object), version: 8 } },
  });
  const loc = renderAt("/plan/room/11", <RoomSettings roomId={11} floorId={1} />);
  const select = await screen.findByLabelText("Show another room here");
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.change(select, { target: { value: "12" } });
  await waitFor(() => expect(loc.history?.at(-1)).toBe("/plan/room/12"));
  const puts = calls.filter((c) => c.method === "PUT").map((c) => c.body as { plan: FloorPlan; version: number });
  expect(puts.map((p) => p.version)).toEqual([3, 7]);
  expect(puts[1].plan.fixtures).toEqual([]);
  expect(relinked(puts[1].plan)).toEqual([["z1", 10], ["kind2", 12], ["halle", null]]);
});

it("does nothing when the change isn't confirmed", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
  const calls = stubApi(base);
  const loc = renderAt("/plan/room/11", <RoomSettings roomId={11} floorId={1} />);
  const select = await screen.findByLabelText("Show another room here");
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.change(select, { target: { value: "12" } });
  expect(calls.some((c) => c.method === "PUT")).toBe(false);
  expect(loc.history).toEqual(["/plan/room/11"]);
});
