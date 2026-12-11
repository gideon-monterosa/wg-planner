/**
 * Floor planner API: typed fetch helpers and TanStack Query hooks for floors, My furniture and room layouts.
 * Saves use optimistic versions: a 409 answer carries the server's current document, see `conflictCurrent`.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ApiError, request } from "../api.ts";
import type {
  Floor,
  FloorHistoryEntry,
  FloorPlan,
  FurnitureModel,
  FurnitureModelInput,
  Layout,
  Placement,
} from "../../shared/plan.ts";

// ---- keys ----
export const plannerKeys = {
  floors: ["floors"] as const,
  floorHistory: (floorId: number) => ["floors", floorId, "history"] as const,
  floorHistoryPlan: (floorId: number, version: number) => ["floors", floorId, "history", version] as const,
  furniture: ["furniture"] as const,
  roomLayouts: (roomId: number) => ["layouts", "room", roomId] as const,
};

// ---- inputs ----
export interface LayoutCreateInput {
  name: string;
  /** Copies placements and closed doors from this layout unless they're given. */
  copyFrom?: number;
  placements?: Placement[];
  closedDoors?: string[];
  /** Fails with 409 `layout_exists` (carrying the active layout as `current`) if the room already has one. */
  ifNoneActive?: boolean;
}
export interface LayoutSaveInput {
  placements: Placement[];
  closedDoors: string[];
  /** The version the edit was based on. */
  version: number;
  /** Sends the request with fetch keepalive (the page is being hidden or left). */
  keepalive?: boolean;
}
export type FurniturePatch = Partial<Omit<FurnitureModelInput, "style">> & { style?: FurnitureModelInput["style"] | null };

// ---- conflicts ----
/**
 * The server's current document when `err` is a 409 conflict from a versioned save (or the active layout when
 * creating a room's first layout found one), otherwise undefined.
 */
export function conflictCurrent<T extends Floor | Layout>(err: unknown): T | undefined {
  if (err instanceof ApiError && err.status === 409 && (err.code === "conflict" || err.code === "layout_exists")) {
    return err.body.current as T | undefined;
  }
  return undefined;
}

// ---- fetch helpers ----
export const plannerApi = {
  floors: () => request<Floor[]>("GET", "/api/floors"),
  createFloor: (input: { name: string; plan: FloorPlan }) => request<Floor>("POST", "/api/floors", input),
  patchFloor: ({ id, ...patch }: { id: number; name?: string; sort?: number }) =>
    request<Floor>("PATCH", `/api/floors/${id}`, patch),
  saveFloorPlan: ({ id, plan, version }: { id: number; plan: FloorPlan; version: number }) =>
    request<Floor>("PUT", `/api/floors/${id}/plan`, { plan, version }),
  floorHistory: (id: number) => request<FloorHistoryEntry[]>("GET", `/api/floors/${id}/history`),
  floorHistoryPlan: (id: number, version: number) =>
    request<{ plan: FloorPlan }>("GET", `/api/floors/${id}/history/${version}`),
  restoreFloor: ({ id, version }: { id: number; version: number }) =>
    request<Floor>("POST", `/api/floors/${id}/restore`, { version }),

  furniture: () => request<FurnitureModel[]>("GET", "/api/furniture"),
  createFurniture: (input: FurnitureModelInput) => request<FurnitureModel>("POST", "/api/furniture", input),
  updateFurniture: ({ id, ...patch }: FurniturePatch & { id: number }) =>
    request<FurnitureModel>("PATCH", `/api/furniture/${id}`, patch),
  deleteFurniture: (id: number) => request<void>("DELETE", `/api/furniture/${id}`),

  roomLayouts: (roomId: number) => request<Layout[]>("GET", `/api/rooms/${roomId}/layouts`),
  createLayout: ({ roomId, ...input }: LayoutCreateInput & { roomId: number }) =>
    request<Layout>("POST", `/api/rooms/${roomId}/layouts`, input),
  updateLayout: ({ id, ...patch }: { id: number; name?: string; isActive?: true }) =>
    request<Layout>("PATCH", `/api/layouts/${id}`, patch),
  saveLayout: ({ id, keepalive, ...input }: LayoutSaveInput & { id: number }) =>
    request<Layout>("PUT", `/api/layouts/${id}/placements`, input, { keepalive }),
  deleteLayout: (id: number) => request<void>("DELETE", `/api/layouts/${id}`),
};

// ---- cache helpers ----
function putFloor(qc: QueryClient, floor: Floor) {
  qc.setQueryData<Floor[]>(plannerKeys.floors, (old) => old?.map((f) => (f.id === floor.id ? floor : f)));
}
/** After a plan changes: the floor list, its history and rooms (saving a plan sets `rooms.floor_id`). */
function afterPlanChange(qc: QueryClient, floor: Floor) {
  putFloor(qc, floor);
  qc.invalidateQueries({ queryKey: plannerKeys.floors });
  qc.invalidateQueries({ queryKey: ["rooms"] });
}
function putLayout(qc: QueryClient, layout: Layout) {
  qc.setQueryData<Layout[]>(plannerKeys.roomLayouts(layout.roomId), (old) =>
    old?.map((l) => (l.id === layout.id ? layout : l)),
  );
}

// ---- floors ----
export const useFloors = () => useQuery({ queryKey: plannerKeys.floors, queryFn: plannerApi.floors });

export function useCreateFloor() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: plannerApi.createFloor, onSuccess: (f) => afterPlanChange(qc, f) });
}

export function usePatchFloor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: plannerApi.patchFloor,
    onSuccess: (f) => {
      putFloor(qc, f);
      qc.invalidateQueries({ queryKey: plannerKeys.floors });
    },
  });
}

/**
 * Saves a floor's whole plan. On 409 the error is an ApiError with code "conflict";
 * `conflictCurrent<Floor>(error)` gives the floor as the server has it now (also written to the cache).
 */
export function useSaveFloorPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: plannerApi.saveFloorPlan,
    onSuccess: (f) => afterPlanChange(qc, f),
    onError: (err) => {
      const current = conflictCurrent<Floor>(err);
      if (current) putFloor(qc, current);
    },
  });
}

export const useFloorHistory = (floorId: number | undefined) =>
  useQuery({
    queryKey: plannerKeys.floorHistory(floorId ?? -1),
    queryFn: () => plannerApi.floorHistory(floorId!),
    enabled: floorId !== undefined,
  });

export const useFloorHistoryPlan = (floorId: number | undefined, version: number | undefined) =>
  useQuery({
    queryKey: plannerKeys.floorHistoryPlan(floorId ?? -1, version ?? -1),
    queryFn: () => plannerApi.floorHistoryPlan(floorId!, version!),
    enabled: floorId !== undefined && version !== undefined,
    staleTime: Infinity, // a stored version never changes
  });

export function useRestoreFloor() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: plannerApi.restoreFloor, onSuccess: (f) => afterPlanChange(qc, f) });
}

// ---- My furniture ----
export const useFurniture = () => useQuery({ queryKey: plannerKeys.furniture, queryFn: plannerApi.furniture });

function useFurnitureMutation<V, R>(mutationFn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => qc.invalidateQueries({ queryKey: plannerKeys.furniture }) });
}
export const useCreateFurniture = () => useFurnitureMutation(plannerApi.createFurniture);
/** Partial update; the server re-validates the merged model. `style: null` clears the style. */
export const useUpdateFurniture = () => useFurnitureMutation(plannerApi.updateFurniture);
export const useDeleteFurniture = () => useFurnitureMutation(plannerApi.deleteFurniture);

// ---- layouts ----
export const useRoomLayouts = (roomId: number | undefined) =>
  useQuery({
    queryKey: plannerKeys.roomLayouts(roomId ?? -1),
    queryFn: () => plannerApi.roomLayouts(roomId!),
    enabled: roomId !== undefined,
  });

export function useCreateLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: plannerApi.createLayout,
    onSuccess: (l) => qc.invalidateQueries({ queryKey: plannerKeys.roomLayouts(l.roomId) }),
    // `layout_exists`: someone else's layout is active now; refetch so the room shows it.
    onError: (_e, { roomId }) => qc.invalidateQueries({ queryKey: plannerKeys.roomLayouts(roomId) }),
  });
}

/** Rename and/or make active (which deactivates the room's other layout). */
export function useUpdateLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: plannerApi.updateLayout,
    onSuccess: (l) => {
      putLayout(qc, l);
      qc.invalidateQueries({ queryKey: plannerKeys.roomLayouts(l.roomId) });
    },
  });
}

/**
 * Saves placements and closed doors (the autosave). On 409, `conflictCurrent<Layout>(error)` gives the layout as
 * the server has it now (also written to the cache). Success only updates the cache: the list order is kept, so an
 * autosave doesn't refetch every room layout.
 */
export function useSaveLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: plannerApi.saveLayout,
    onSuccess: (l) => putLayout(qc, l),
    onError: (err) => {
      const current = conflictCurrent<Layout>(err);
      if (current) putLayout(qc, current);
    },
  });
}

export function useDeleteLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: number; roomId: number }) => plannerApi.deleteLayout(id),
    onSuccess: (_v, { roomId }) => qc.invalidateQueries({ queryKey: plannerKeys.roomLayouts(roomId) }),
  });
}
