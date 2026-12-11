import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import FloorOverview from "../../../src/web/pages/plan/FloorOverview";
import { FLOOR, PEOPLE, ROOMS, renderAt, stubApi } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const api = (floors: unknown[] = [FLOOR]) =>
  stubApi({ "GET /api/floors": floors, "GET /api/rooms": ROOMS, "GET /api/people": PEOPLE });

it("draws the floor and lists its rooms with owner and area", async () => {
  api();
  renderAt("/plan", <FloorOverview />);
  const plan = await screen.findByRole("group", { name: "Floor plan" });
  expect(within(plan).getByRole("link", { name: "Open Gideon's Zimmer" })).toHaveAttribute("href", "/plan/room/10");
  expect(within(plan).getByRole("link", { name: "Open Kind 2" })).toHaveAttribute("href", "/plan/room/11");
  // The hall is no app room: drawn and labelled, but not a link.
  expect(within(plan).queryByRole("link", { name: /Halle/ })).toBeNull();
  expect(within(plan).getByText("Halle")).toBeInTheDocument();

  const list = screen.getByRole("heading", { name: "Rooms on 1st floor" }).nextElementSibling as HTMLElement;
  const gideon = within(list).getByRole("link", { name: /Gideon's Zimmer/ });
  expect(gideon).toHaveAttribute("href", "/plan/room/10");
  expect(gideon).toHaveTextContent("Gideon");
  expect(gideon).toHaveTextContent("12.0 m²");
  expect(within(list).getByRole("link", { name: /Kind 2/ })).toHaveTextContent("Shared");
  expect(screen.getByRole("link", { name: "My furniture" })).toHaveAttribute("href", "/plan/furniture");
});

it("navigates to a room's planner when it's tapped on the plan", async () => {
  api();
  const loc = renderAt("/plan", <FloorOverview />);
  fireEvent.click(await screen.findByRole("link", { name: "Open Kind 2" }));
  expect(loc.history?.at(-1)).toBe("/plan/room/11");
});

it("lists app rooms that aren't on any plan", async () => {
  api();
  renderAt("/plan", <FloorOverview />);
  const heading = await screen.findByRole("heading", { name: "Rooms not on the plan" });
  const list = heading.parentElement!.querySelector("ul")!;
  expect(Array.from(list.querySelectorAll("li")).map((li) => li.textContent)).toEqual(["Manu's ZimmerManu", "KellerShared"]);
});

it("shows floor tabs when there are several floors", async () => {
  api([FLOOR, { ...FLOOR, id: 2, name: "Ground floor", sort: 0, plan: { ...FLOOR.plan, rooms: [] } }]);
  renderAt("/plan", <FloorOverview />);
  const tabs = await screen.findByRole("tablist", { name: "Floors" });
  expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Ground floor", "1st floor"]);
  expect(within(tabs).getByRole("tab", { name: "Ground floor" })).toHaveAttribute("aria-selected", "true");
  fireEvent.click(within(tabs).getByRole("tab", { name: "1st floor" }));
  expect(await screen.findByRole("heading", { name: "Rooms on 1st floor" })).toBeInTheDocument();
});

it("explains how floors get added when there are none", async () => {
  api([]);
  renderAt("/plan", <FloorOverview />);
  expect(await screen.findByText("No floor plans yet.")).toBeInTheDocument();
  expect(screen.getByText("edit-floorplan")).toBeInTheDocument();
});
