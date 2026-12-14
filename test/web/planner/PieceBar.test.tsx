import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { CheckResult } from "../../../src/web/planner/geometry.ts";
import { PieceBar } from "../../../src/web/planner/ui/PieceBar.tsx";
import { shortStatus } from "../../../src/web/planner/ui/status.ts";
import { piece } from "../fixtures/zimmer1-plan.ts";

const OK: CheckResult = { wall: false, tall: false, ceil: 2.5, doors: [], doorIds: [], overlap: [], overlapIds: [], float: false, clothes: false, ends: null, bad: false, mid: false };
const handlers = () => ({ onTurn: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onDone: vi.fn(), onEdit: vi.fn() });
const bed = piece({ kind: "bed", name: "A very long bed name that has to be cut off", w: 1.4, d: 2, h: 0.9, x: 1, y: 1 });

it("shows the name, size and status, and runs its actions", () => {
  const h = handlers();
  render(<PieceBar piece={bed} result={{ ...OK, tall: true, bad: true }} {...h} />);
  expect(screen.getByRole("heading", { name: bed.name })).toHaveClass("truncate");
  expect(screen.getByText("140 × 200 × 90 cm")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Too tall here");
  for (const [name, fn] of [["Turn 90°", h.onTurn], ["Duplicate", h.onDuplicate], ["Delete", h.onDelete], ["Edit", h.onEdit], ["Done", h.onDone]] as const) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(fn).toHaveBeenCalledTimes(1);
  }
});

it("has no Edit button in the side panel, and tells whether the editor is open in the sheet", () => {
  const { onEdit, ...h } = handlers();
  const { rerender } = render(<PieceBar piece={bed} result={OK} {...h} />);
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  rerender(<PieceBar piece={bed} result={OK} {...h} onEdit={onEdit} editing />);
  expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
});

it("names the worst finding first", () => {
  expect(shortStatus(OK)).toEqual({ level: "ok", text: "Fits" });
  expect(shortStatus({ ...OK, mid: true, doors: ["hall door"], overlap: ["Desk"] }).text).toBe("Blocks a door");
  expect(shortStatus({ ...OK, bad: true, mid: true, wall: true, overlap: ["Desk"] }).level).toBe("bad");
});
