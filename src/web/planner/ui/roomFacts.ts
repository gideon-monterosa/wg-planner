/** The Room tab's facts table (pure). */
import type { FloorPlan } from "../../../shared/plan.ts";
import { areaWithHeadroom, netFloorArea, roomArea, roomBounds, roomCeiling } from "../geometry.ts";
import { m2 } from "./units.ts";

export interface RoomFact {
  label: string;
  value: string;
}

export function roomFacts(plan: FloorPlan, roomKey: string): RoomFact[] {
  const c = roomCeiling(plan, roomKey);
  const [, y0, , y1] = roomBounds(plan, roomKey);
  const area = roomArea(plan, roomKey);
  const net = netFloorArea(plan, roomKey);
  const facts: RoomFact[] = [{ label: "Floor area", value: m2(area) }];
  if (Math.abs(net - area) > 0.05) facts.push({ label: "Floor area without counters, chimneys and stairs", value: m2(net) });
  if (c.type === "gable") {
    facts.push({ label: "Area with ceiling ≥ 2.20 m (wardrobe height)", value: m2(areaWithHeadroom(plan, roomKey, 2.2)) });
    facts.push({ label: "Flat ceiling", value: `${c.flatH.toFixed(2)} m` });
    if (y0 <= c.northEaveY + 0.3) facts.push({ label: "Kneewall (north)", value: `${c.northKneewallH.toFixed(2)} m` });
    if (y1 >= c.southEaveY - 0.3) facts.push({ label: "Kneewall (south)", value: `${c.southKneewallH.toFixed(2)} m` });
    facts.push({ label: "Roof pitch", value: `${c.pitchDeg}°` });
  } else facts.push({ label: "Ceiling height", value: `${c.h.toFixed(2)} m` });
  return facts;
}
