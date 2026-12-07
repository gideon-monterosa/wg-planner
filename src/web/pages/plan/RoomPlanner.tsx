// Placeholder for task E's 3D room planner (replaced at merge). Imports three so the code split is real.
import { REVISION } from "three";
import type { ReactNode } from "react";

export default function RoomPlanner({ roomId, roomSettings }: { roomId: number; roomSettings?: ReactNode }) {
  return (
    <div className="h-full overflow-auto p-4" data-testid="room-planner" data-three={REVISION}>
      <p className="mb-4 text-[var(--muted)]">Room planner for room {roomId} (placeholder).</p>
      <div className="max-w-sm">{roomSettings}</div>
    </div>
  );
}
