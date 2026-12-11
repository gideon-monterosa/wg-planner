import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { Floor, FloorPlan } from "../../../src/shared/plan";

export const PEOPLE = [
  { id: 1, name: "Gideon", email: "g@x", sort: 1 },
  { id: 2, name: "Manu", email: "m@x", sort: 2 },
];

export const ROOMS = [
  { id: 10, name: "Gideon's Zimmer", personId: 1, sort: 1, floorId: 1 },
  { id: 11, name: "Kind 2", personId: null, sort: 2, floorId: 1 },
  { id: 12, name: "Manu's Zimmer", personId: 2, sort: 3, floorId: null },
  { id: 13, name: "Keller", personId: null, sort: 4, floorId: null },
];

export const PLAN: FloorPlan = {
  schema: 1,
  ceiling: { type: "flat", h: 2.5 },
  rooms: [
    { key: "z1", roomId: 10, finish: "parquet", rects: [[0, 0, 4, 3]], note: "" },
    { key: "kind2", roomId: 11, finish: "parquet", rects: [[4.1, 0, 8, 3]], note: "" },
    { key: "halle", roomId: null, label: "Halle", finish: "tile", rects: [[0, 3.1, 8, 5]], note: "" },
  ],
  walls: [
    {
      id: "w1", kind: "interior", rect: [4, 0, 4.1, 3],
      openings: [{ kind: "door", id: "d1", from: 1, to: 1.8, height: 2, hinge: "start", swing: 1 }],
    },
    { id: "w2", kind: "eave", rect: [0, -0.2, 8, 0], openings: [{ kind: "window", id: "win1", from: 1, to: 2, sill: 0.9, top: 2 }] },
  ],
  fixtures: [{ id: "post", kind: "post", name: "Post", rect: [2, 2, 2.1, 2.1], z0: 0, z1: 2.5, solid: true, surface: false, params: {} }],
};

export const FLOOR: Floor = { id: 1, name: "1st floor", sort: 1, plan: PLAN, version: 3, updatedAt: "", updatedBy: null };

export type Handler = (body: unknown) => { status?: number; body: unknown };

/** Stubs fetch with "METHOD /path" handlers (GETs may be plain values) and records every call. */
export function stubApi(routes: Record<string, unknown>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (route === undefined) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    const res = typeof route === "function" ? (route as Handler)(body) : { body: route };
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), { status: res.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return calls;
}

export function renderAt(path: string, ui: ReactNode) {
  const loc = memoryLocation({ path, record: true });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Router hook={loc.hook}>{ui}</Router>
    </QueryClientProvider>,
  );
  return loc;
}
