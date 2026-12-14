import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BottomSheet } from "../../../src/web/planner/ui/BottomSheet.tsx";
import type { SheetStop } from "../../../src/web/planner/ui/sheet.ts";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // jsdom has no layout: a 500 px container; the sheet is as tall as its style says, the header 70 px.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === "box" ? 500 : this.offsetHeight;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "SECTION" ? parseFloat(this.style.height) || 0 : this.classList.contains("touch-none") ? 70 : 0;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(onTab = vi.fn(), onHeights = vi.fn()) {
  function Host() {
    const [stop, setStop] = useState<SheetStop>("peek");
    return (
      <div data-testid="box">
        <BottomSheet label="Panel" stop={stop} onStop={setStop} onHeights={onHeights} header={<button onClick={onTab}>Tab</button>}>
          <input aria-label="Field" />
        </BottomSheet>
      </div>
    );
  }
  render(<Host />);
  return { sheet: screen.getByLabelText("Panel"), tab: screen.getByText("Tab"), onTab, onHeights };
}

function pointer(type: "pointerDown" | "pointerMove" | "pointerUp", el: Element, clientY: number, t: number) {
  const e = createEvent[type](el, { pointerId: 1, isPrimary: true, pointerType: "touch", button: 0, buttons: 1, clientY });
  Object.defineProperty(e, "timeStamp", { value: t });
  fireEvent(el, e);
}

it("reports its stops and follows a drag on the header, without tapping the tab under the finger", () => {
  const { sheet, tab, onTab, onHeights } = setup();
  expect(onHeights).toHaveBeenLastCalledWith({ peek: 70, half: 250, full: 492 });
  expect(sheet.style.height).toBe("70px");
  pointer("pointerDown", tab, 450, 0);
  pointer("pointerMove", tab, 300, 500);
  expect(sheet.style.height).toBe("220px");
  pointer("pointerUp", tab, 300, 1000);
  fireEvent.click(tab);
  expect(onTab).not.toHaveBeenCalled();
  expect(sheet).toHaveAttribute("data-stop", "half");
  expect(sheet.style.height).toBe("250px");
  act(() => void vi.runAllTimers());
  fireEvent.click(tab);
  expect(onTab).toHaveBeenCalledTimes(1);
});

it("treats a small movement as a tap, and commits the edited field when the header is touched", () => {
  const { sheet, tab, onTab } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Open the panel" }));
  const field = screen.getByLabelText("Field");
  field.focus();
  pointer("pointerDown", tab, 200, 0);
  expect(field).not.toHaveFocus();
  pointer("pointerMove", tab, 203, 20);
  pointer("pointerUp", tab, 203, 40);
  fireEvent.click(tab);
  expect(onTab).toHaveBeenCalledTimes(1);
  expect(sheet).toHaveAttribute("data-stop", "half");
});
