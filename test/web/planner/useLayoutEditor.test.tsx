import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { Layout } from "../../../src/shared/plan.ts";
import { useLayoutEditor } from "../../../src/web/planner/ui/useLayoutEditor.ts";
import { piece } from "../fixtures/zimmer1-plan.ts";

const LAYOUT: Layout = {
  id: 7, roomId: 5, name: "Mine", ownerPersonId: null, isActive: true, placements: [], closedDoors: [], version: 1,
  updatedAt: "", updatedBy: null,
};

function setup() {
  const calls: { method: string; path: string; body: unknown; keepalive?: boolean }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body, keepalive: init?.keepalive });
      if (method === "GET") return new Response(JSON.stringify([LAYOUT]));
      return new Response(JSON.stringify({ ...LAYOUT, ...body, version: body.version + 1 }));
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useLayoutEditor(5), { wrapper });
  return { calls, hook, puts: () => calls.filter((c) => c.method === "PUT") };
}

afterEach(() => vi.unstubAllGlobals());

const a = piece({ kind: "box", w: 0.5, d: 0.5, h: 0.5, x: 1, y: 1 });

it("saves the last change when the planner unmounts", async () => {
  const { hook, puts } = setup();
  await waitFor(() => expect(hook.result.current.active?.id).toBe(7));
  act(() => hook.result.current.commit({ placements: [a], closedDoors: [] }));
  expect(puts()).toHaveLength(0);
  const errors = vi.spyOn(console, "error");
  hook.unmount();
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(puts()[0]).toMatchObject({ path: "/api/layouts/7/placements", body: { placements: [a], version: 1 } });
  expect(errors).not.toHaveBeenCalled();
});

it("saves with fetch keepalive when the page is hidden or left", async () => {
  const { hook, puts } = setup();
  await waitFor(() => expect(hook.result.current.active?.id).toBe(7));
  act(() => hook.result.current.commit({ placements: [a], closedDoors: [] }));
  window.dispatchEvent(new Event("pagehide"));
  // The request starts synchronously, inside the event.
  expect(puts()).toEqual([expect.objectContaining({ keepalive: true, body: expect.objectContaining({ version: 1 }) })]);
  await waitFor(() => expect(hook.result.current.status).toBe("saved"));

  act(() => hook.result.current.commit({ placements: [], closedDoors: [] }));
  const vis = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  vis.mockRestore();
  expect(puts()).toHaveLength(2);
  expect(puts()[1]).toMatchObject({ keepalive: true, body: { placements: [], version: 2 } });
  hook.unmount();
});
