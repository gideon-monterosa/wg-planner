import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { Layout } from "../../../src/shared/plan";
import { ShapePanel } from "../../../src/web/planner/shape/ShapePanel";
import { useShapeEditor, type ShapeEditor } from "../../../src/web/planner/shape/useShapeEditor";
import { CheckTab } from "../../../src/web/planner/ui/CheckTab";
import { LayoutsSection } from "../../../src/web/planner/ui/LayoutsSection";
import { FLOOR, PLAN, renderAt, stubApi } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* ---- layouts ---- */

const layout = (id: number, name: string, over: Partial<Layout> = {}): Layout => ({
  id, roomId: 10, name, ownerPersonId: null, isActive: false, placements: [], closedDoors: [], version: 1,
  updatedAt: "2026-12-01 10:00:00", updatedBy: null, ...over,
});
const A = layout(1, "By the window");
const B = layout(2, "Sofa first", { isActive: true });

function showLayouts(layouts: Layout[], routes: Record<string, unknown> = {}) {
  const calls = stubApi(routes);
  const flush = vi.fn(async () => {});
  renderAt("/", <LayoutsSection roomId={10} plan={PLAN} roomKey="z1" layouts={layouts} activeId={2} placements={[]} closedDoors={["d1"]} flush={flush} />);
  return { calls, flush };
}

it("lists layouts oldest first, whatever order they come in, and marks the active one", () => {
  showLayouts([B, A]);
  const cards = screen.getAllByRole("listitem");
  expect(cards.map((c) => within(c).getByRole("textbox").getAttribute("value"))).toEqual(["By the window", "Sofa first"]);
  expect(within(cards[1]!).getByText("Active")).toBeInTheDocument();
  expect(within(cards[1]!).queryByRole("button", { name: /^Use/ })).toBeNull();
});

it("uses a layout after saving pending changes", async () => {
  const { calls, flush } = showLayouts([A, B], { "PATCH /api/layouts/1": { ...A, isActive: true } });
  fireEvent.click(screen.getByRole("button", { name: "Use By the window" }));
  await waitFor(() => expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ path: "/api/layouts/1", body: { isActive: true } }));
  expect(flush).toHaveBeenCalled();
});

it("keeps copy, overwrite and delete under More, the last two behind a second tap", async () => {
  const { calls } = showLayouts([A, B], { "PUT /api/layouts/1/placements": { ...A, version: 2 }, "DELETE /api/layouts/1": () => ({ status: 204, body: undefined }) });
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More for By the window" }));
  const menu = () => screen.getByRole("group", { name: "Actions for By the window" });
  expect(within(menu()).getByRole("button", { name: "Copy" })).toBeInTheDocument();
  fireEvent.click(within(menu()).getByRole("button", { name: "Overwrite" }));
  expect(calls.some((c) => c.method === "PUT")).toBe(false);
  fireEvent.click(within(menu()).getByRole("button", { name: "Overwrite?" }));
  await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ placements: [], closedDoors: ["d1"], version: 1 }));
  await waitFor(() => expect(screen.queryByRole("group", { name: "Actions for By the window" })).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "More for By the window" }));
  fireEvent.click(within(menu()).getByRole("button", { name: "Delete" }));
  fireEvent.click(within(menu()).getByRole("button", { name: "Delete?" }));
  await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
});

/* ---- check ---- */

it("shows the score first, then the rules with their status in words", () => {
  renderAt("/", <CheckTab items={[{ status: "ok", title: "Walkways", detail: "Wide enough" }, { status: "bad", title: "Door", detail: "Blocked" }]} />);
  expect(screen.getByText("1 of 2 good")).toBeInTheDocument();
  expect(screen.getByText("1 problem")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")[1]).toHaveTextContent("DoorProblemBlocked");
});

/* ---- shape ---- */

let editor: ShapeEditor;
function Shape() {
  const e = useShapeEditor(FLOOR, "z1");
  useLayoutEffect(() => {
    editor = e;
  });
  return <ShapePanel editor={e} roomKey="z1" />;
}
function startShape(routes: Record<string, unknown> = {}) {
  const calls = stubApi(routes);
  renderAt("/", <Shape />);
  act(() => editor.start());
  return calls;
}
const type = (label: string, value: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

it("picks a post from its list, changes it by number, undoes and saves", async () => {
  const calls = startShape({ "PUT /api/floors/1/plan": (b) => ({ body: { ...FLOOR, ...(b as object), version: 4 } }) });
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Post", hidden: true }));
  const box = screen.getByRole("region", { name: "Post" });
  // The numbers come before the lists.
  expect(box.compareDocumentPosition(screen.getByText("Rectangles")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  type("West edge", "250");
  expect(editor.session!.draft.fixtures[0]!.rect[0]).toBe(2);
  type("East edge", "230");
  expect(editor.session!.draft.fixtures[0]!.rect[2]).toBe(2.3);
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(editor.session!.draft).toEqual(PLAN);
  type("Width", "20");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(editor.session).toBeNull());
  expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ version: 3, plan: { fixtures: [{ rect: [2, 2, 2.2, 2.1] }] } });
});

it("says next to Save what stops it, and offers both ways out of a conflict", async () => {
  startShape({ "PUT /api/floors/1/plan": () => ({ status: 409, body: { error: "conflict", current: { ...FLOOR, version: 9 } } }) });
  const header = () => screen.getByRole("heading", { name: "Edit shape" }).closest(".sticky") as HTMLElement;
  act(() => editor.select({ t: "rect", i: 0 }));
  type("East edge", "500"); // into the next room
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(within(header()).getByRole("alert")).toHaveTextContent("z1 overlaps kind2");
  type("East edge", "395");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(await within(header()).findByRole("button", { name: "Re-apply mine" }));
  expect(editor.session).toMatchObject({ version: 9, conflict: null });
  expect(editor.session!.draft.rooms[0]!.rects).toEqual([[0, 0, 3.95, 3]]);
});

it("asks before dropping changes, and deletes the selection with the keyboard", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  startShape();
  act(() => editor.select({ t: "fixture", id: "post" }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(editor.session!.draft.fixtures[0]!.rect[0]).toBe(2.01);
  fireEvent.keyDown(window, { key: "Delete" });
  expect(editor.session!.draft.fixtures).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(editor.session).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(editor.session).toBeNull();
  expect(confirm).toHaveBeenCalledTimes(2);
});
