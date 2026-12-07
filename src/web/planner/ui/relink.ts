import type { FloorPlan } from "../../../shared/plan.ts";

/** The plan with the room that shows app room `from` showing app room `to` instead. */
export function relinkPlan(plan: FloorPlan, from: number, to: number): FloorPlan {
  return { ...plan, rooms: plan.rooms.map((r) => (r.roomId === from ? { ...r, roomId: to } : r)) };
}
