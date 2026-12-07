import { useEffect, useRef, useState } from "react";
import { Link, Redirect, Route, Switch, useLocation, useRoute } from "wouter";
import { ApiError, useMe, useRooms } from "./api.ts";
import { BottomNav, TopBar } from "./components/AppNav.tsx";
import ItemModal from "./components/ItemModal.tsx";
import Ideas from "./pages/Ideas.tsx";
import MovingList from "./pages/MovingList.tsx";
import NotFound from "./pages/NotFound.tsx";
import Overview from "./pages/Overview.tsx";
import FloorOverview from "./pages/plan/FloorOverview.tsx";
import FurnitureManager from "./pages/plan/FurnitureManager.tsx";
import PlanRoomPage from "./pages/plan/PlanRoomPage.tsx";
import Settings from "./pages/Settings.tsx";

/** Top bar title in the room planner: back to the floor plan, and the room's name. */
function PlanRoomTitle({ roomId }: { roomId: number }) {
  const rooms = useRooms();
  const name = rooms.data?.find((r) => r.id === roomId)?.name;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Link
        href="/plan"
        aria-label="Back to the floor plan"
        className="-ml-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-xl hover:bg-[var(--line)]/60"
      >
        ←
      </Link>
      <span className="truncate font-semibold">{name ?? "Room"}</span>
    </div>
  );
}

/**
 * The room planner fills the viewport below the top bar: no max-width, no page padding, and no bottom nav on
 * phones (the planner has its own bottom sheet; the top bar's back arrow returns to /plan).
 */
function PlanRoomShell({ roomId }: { roomId: number }) {
  return (
    <div className="flex h-dvh flex-col">
      <TopBar wide title={<PlanRoomTitle roomId={roomId} />} />
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {Number.isInteger(roomId) && roomId > 0 ? <PlanRoomPage roomId={roomId} /> : <NotFound />}
      </main>
    </div>
  );
}

function Shell() {
  const [location, navigate] = useLocation();
  const [isItem, itemParams] = useRoute("/items/:id");
  const [isList] = useRoute("/");
  const [isIdeas] = useRoute("/ideas");
  const [isOverview] = useRoute("/overview");
  const [isSettings] = useRoute("/settings");
  const [isPlanRoom, planRoomParams] = useRoute("/plan/room/:roomId");
  // The page an item dialog overlays: the one it was opened from (List or Ideas); a deep link gets the list.
  const [background, setBackground] = useState<"/" | "/ideas">(isIdeas ? "/ideas" : "/");
  const nextBackground = isIdeas ? "/ideas" : isItem ? background : "/";
  if (nextBackground !== background) setBackground(nextBackground);
  // Track whether the entry before the current one is that page inside this app (not a deep link).
  const prev = useRef<string | null>(null);
  const cur = useRef(location);
  useEffect(() => {
    if (cur.current !== location) {
      prev.current = cur.current;
      cur.current = location;
    }
  }, [location]);

  // history.back() is async: guard so a double close can't leave the app.
  const closing = useRef(false);
  const itemId = isItem ? itemParams?.id : null;
  useEffect(() => {
    closing.current = false;
  }, [itemId]);
  const closeItem = () => {
    if (closing.current) return;
    closing.current = true;
    if (prev.current === nextBackground) window.history.back();
    else navigate(nextBackground, { replace: true });
  };

  if (isPlanRoom) return <PlanRoomShell roomId={Number(planRoomParams?.roomId)} />;

  const known = isItem || isList || isIdeas || isOverview || isSettings;
  // List and Ideas stay mounted under an open item, so closing it keeps their filters and drafts.
  const showList = isList || (isItem && nextBackground === "/");
  const showIdeas = isIdeas || (isItem && nextBackground === "/ideas");
  return (
    <div className="min-h-dvh">
      <TopBar inert={isItem} itemTab={nextBackground} />
      <main className="mx-auto max-w-xl px-4 pt-2 pb-24 md:max-w-5xl md:px-6 md:pt-6 md:pb-8" inert={isItem}>
        {showList && <MovingList />}
        {showIdeas && <Ideas />}
        <Switch>
          <Route path="/overview" component={Overview} />
          <Route path="/settings" component={Settings} />
          <Route path="/plan" component={FloorOverview} />
          <Route path="/plan/furniture" component={FurnitureManager} />
          <Route path="/rooms"><Redirect to="/settings" replace /></Route>
          <Route path="/people"><Redirect to="/settings" replace /></Route>
          {!known && <Route component={NotFound} />}
        </Switch>
      </main>
      {isItem && <ItemModal id={Number(itemParams?.id)} onClose={closeItem} />}
      <BottomNav inert={isItem} itemTab={nextBackground} />
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">{children}</main>;
}

export default function App() {
  const me = useMe();
  if (me.isPending) return <Centered><p className="text-[var(--muted)]">Loading…</p></Centered>;
  if (me.error instanceof ApiError && me.error.status === 403) {
    const email = me.error.email ?? "this account";
    return (
      <Centered>
        <p className="max-w-sm">
          You're signed in as {email}, but you haven't been added yet. Ask a flatmate to add you under People.
        </p>
      </Centered>
    );
  }
  if (me.error) {
    return (
      <Centered>
        <p role="alert" className="text-[var(--muted)]">Something went wrong while loading WG Planner.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-11 rounded-lg bg-[var(--accent-fill)] px-4 font-medium text-white"
        >
          Reload
        </button>
      </Centered>
    );
  }
  return <Shell />;
}
