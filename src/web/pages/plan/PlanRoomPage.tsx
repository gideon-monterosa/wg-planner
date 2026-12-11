import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "wouter";
import { useRooms } from "../../api.ts";
import ShapeSection from "../../planner/shape/ShapeSection.tsx";
import RoomSettings from "../../planner/ui/RoomSettings.tsx";

// three.js and the planner only load when a room opens.
const RoomPlanner = lazy(() => import("./RoomPlanner.tsx"));

function Message({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      {children}
      <Link href="/plan" className="inline-flex min-h-11 items-center px-2 text-[var(--accent)] underline">
        Back to the floor plan
      </Link>
    </div>
  );
}

const Loading = ({ what = "" }: { what?: string }) => (
  <p className="p-4 text-[var(--muted)]">Loading{what}…</p>
);

/** `/plan/room/:roomId`: the room planner, filling the space below the top bar. */
export default function PlanRoomPage({ roomId }: { roomId: number }) {
  const rooms = useRooms();
  const room = rooms.data?.find((r) => r.id === roomId);
  if (rooms.isPending) return <Loading />;
  if (rooms.isError) return <Message><p role="alert">Could not load the rooms.</p></Message>;
  // Right after a re-link the rooms refetch and the new room may not show its floor yet: wait, don't flash.
  if (!room || room.floorId == null) {
    if (rooms.isFetching) return <Loading />;
    return (
      <Message>
        <p>{room ? `${room.name} isn't on a floor plan.` : "This room doesn't exist (any more)."}</p>
      </Message>
    );
  }
  return (
    <Suspense fallback={<Loading what=" the planner" />}>
      <RoomPlanner
        key={roomId}
        roomId={roomId}
        roomSettings={<RoomSettings roomId={roomId} floorId={room.floorId} />}
        editShape={<ShapeSection floorId={room.floorId} />}
      />
    </Suspense>
  );
}
