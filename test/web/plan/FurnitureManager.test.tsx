import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FurnitureModel } from "../../../src/shared/plan";
import FurnitureManager from "../../../src/web/pages/plan/FurnitureManager";
import { PEOPLE, renderAt, stubApi } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SOFA: FurnitureModel = {
  id: 1, key: "teddy-sofa", kind: "sofa", style: "teddy", name: "Teddy sofa", w: 2.1, d: 0.95, h: 0.8, color: "#e8e1d4",
  params: {}, status: "considering", ownerPersonId: 1, url: "https://shop.example/sofa", priceCents: 89900, itemId: null,
  notes: "", updatedAt: "",
};
const WARDROBE: FurnitureModel = {
  ...SOFA, id: 2, key: "pipe", kind: "pipe", style: undefined, name: "Pipe wardrobe", w: 1.6, d: 0.5, h: 2.7,
  color: "#333333", status: "own", ownerPersonId: null, url: "", priceCents: null,
};

function setup(extra: Record<string, unknown> = {}) {
  return stubApi({ "GET /api/furniture": [SOFA, WARDROBE], "GET /api/people": PEOPLE, ...extra });
}

const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

it("lists My furniture with size, owner, price and shop link, owned pieces first", async () => {
  setup();
  renderAt("/plan/furniture", <FurnitureManager />);
  await screen.findByText("Teddy sofa");
  expect(screen.getAllByRole("listitem").map((li) => within(li).getByText(/sofa$|wardrobe$/).textContent)).toEqual(["Pipe wardrobe", "Teddy sofa"]);
  const sofa = row("Teddy sofa");
  expect(sofa).toHaveTextContent("Sofa · 210 × 95 × 80 cm · Gideon");
  expect(sofa).toHaveTextContent("CHF 899.–");
  expect(within(sofa).getByRole("link", { name: "Shop" })).toHaveAttribute("href", "https://shop.example/sofa");
  expect(row("Pipe wardrobe")).toHaveTextContent("Shared");
  expect(row("Pipe wardrobe")).toHaveTextContent("Pipe wardrobe · 160 × 50 × 270 cm");
});

it("names kinds in words and doesn't cut long names off", async () => {
  const name = "Louis Poulsen Nessino table lamp in transparent orange, the small one";
  stubApi({ "GET /api/furniture": [{ ...SOFA, kind: "tlamp", name }], "GET /api/people": PEOPLE });
  renderAt("/plan/furniture", <FurnitureManager />);
  expect(await screen.findByText(name)).not.toHaveClass("truncate");
  expect(row(name)).toHaveTextContent("Table lamp · ");
  expect(document.body).not.toHaveTextContent(/tlamp|agent|skill/);
});

it("toggles the status", async () => {
  const calls = setup({ "PATCH /api/furniture/1": (b) => ({ body: { ...SOFA, ...(b as object) } }) });
  renderAt("/plan/furniture", <FurnitureManager />);
  await screen.findByText("Teddy sofa");
  const group = within(row("Teddy sofa")).getByRole("group", { name: "Status of Teddy sofa" });
  expect(within(group).getByRole("button", { name: "Considering" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(group).getByRole("button", { name: "Own" }));
  await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "own" }));
});

it("edits a piece in place", async () => {
  const calls = setup({ "PATCH /api/furniture/1": (b) => ({ body: { ...SOFA, ...(b as object) } }) });
  renderAt("/plan/furniture", <FurnitureManager />);
  await screen.findByText("Teddy sofa");
  fireEvent.click(within(row("Teddy sofa")).getByRole("button", { name: "Edit" }));
  const form = screen.getByRole("form", { name: "Edit Teddy sofa" });
  fireEvent.change(within(form).getByLabelText("Width cm"), { target: { value: "220" } });
  fireEvent.change(within(form).getByLabelText("Price CHF"), { target: { value: "799" } });
  fireEvent.change(within(form).getByLabelText("Shop link"), { target: { value: "shop.example/new" } });
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
  const body = calls.find((c) => c.method === "PATCH")?.body as Record<string, unknown>;
  expect(body).toMatchObject({ w: 2.2, d: 0.95, priceCents: 79900, url: "https://shop.example/new", ownerPersonId: 1 });
});

it("deletes a piece after confirming, and not without", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const calls = setup({ "DELETE /api/furniture/2": { status: 204, body: undefined } });
  renderAt("/plan/furniture", <FurnitureManager />);
  await screen.findByText("Pipe wardrobe");
  const del = screen.getByRole("button", { name: "Delete Pipe wardrobe" });
  fireEvent.click(del);
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  fireEvent.click(del);
  await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/api/furniture/2")).toBe(true));
  expect(confirm).toHaveBeenCalledTimes(2);
});
