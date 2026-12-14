/**
 * The planner's panel on phones: a sheet over the plan with three stops (peek = handle and header only, half, full).
 * Drag the handle or the header, tap the handle, or use the arrow keys on it. Heights come from the container, so
 * the page's size (folding, Safari's bars) is followed and the keyboard doesn't matter.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { releaseVelocity, settleStop, sheetHeights, stepStop, tapStop, type DragSample, type SheetHeights, type SheetStop } from "./sheet.ts";

/** Movement (px) that turns a tap on the header into a drag. */
const SLOP = 6;

export interface BottomSheetProps {
  label: string;
  stop: SheetStop;
  onStop: (s: SheetStop) => void;
  /** The stops' heights in px, whenever they change. */
  onHeights?: (h: SheetHeights) => void;
  /** Always visible, also at peek: the tabs or the selected piece's bar. */
  header: ReactNode;
  children: ReactNode;
  bodyRef?: Ref<HTMLDivElement>;
}

export function BottomSheet({ label, stop, onStop, onHeights, header, children, bodyRef }: BottomSheetProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<SheetHeights | null>(null);
  /** The height under the finger while dragging. */
  const [dragH, setDragH] = useState<number | null>(null);
  const drag = useRef<{ id: number; y: number; h: number; moved: boolean; samples: DragSample[] } | null>(null);
  const swallowClick = useRef(false);

  const measure = useCallback(() => {
    const sheet = sheetRef.current;
    const box = sheet?.parentElement;
    if (!sheet || !box || !headRef.current || !safeRef.current) return;
    const border = sheet.offsetHeight - sheet.clientHeight;
    const next = sheetHeights(box.clientHeight, headRef.current.offsetHeight + safeRef.current.offsetHeight + border);
    setHeights((o) => (o && o.peek === next.peek && o.half === next.half && o.full === next.full ? o : next));
  }, []);
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [sheetRef.current?.parentElement, headRef.current, safeRef.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  useEffect(() => {
    if (heights) onHeights?.(heights);
  }, [heights, onHeights]);

  const onDown = (e: ReactPointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    // Commits a field that is being edited and closes the keyboard (iOS keeps the focus when a button is tapped).
    const active = document.activeElement;
    if (active instanceof HTMLElement && sheetRef.current?.contains(active) && !headRef.current?.contains(active)) active.blur();
    swallowClick.current = false;
    drag.current = { id: e.pointerId, y: e.clientY, h: sheetRef.current?.offsetHeight ?? 0, moved: false, samples: [{ t: e.timeStamp, y: e.clientY }] };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !heights) return;
    if (!d.moved) {
      if (e.pointerType === "mouse" && e.buttons === 0) {
        drag.current = null; // released outside the header
        return;
      }
      if (Math.abs(e.clientY - d.y) < SLOP) return;
      d.moved = true;
      headRef.current?.setPointerCapture?.(e.pointerId);
    }
    d.samples = [...d.samples.slice(-12), { t: e.timeStamp, y: e.clientY }];
    setDragH(Math.min(heights.full, Math.max(heights.peek, d.h + d.y - e.clientY)));
  };
  const end = (e: ReactPointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragH(null);
    if (!d.moved || !heights) return;
    // The drag may end on a tab or a button: that isn't a tap on it.
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
    const h = Math.min(heights.full, Math.max(heights.peek, d.h + d.y - (cancelled ? d.samples[d.samples.length - 1]!.y : e.clientY)));
    onStop(settleStop(h, cancelled ? 0 : releaseVelocity(d.samples, e.timeStamp), heights));
  };

  // iOS scrolls the page to show a focused field and can leave it there when the keyboard closes.
  const onBlur = () => {
    setTimeout(() => {
      if (window.scrollY !== 0 && !sheetRef.current?.contains(document.activeElement)) window.scrollTo(0, 0);
    }, 50);
  };

  const closed = stop === "peek" && dragH === null;
  const height = dragH ?? heights?.[stop];
  return (
    <section
      ref={sheetRef}
      aria-label={label}
      data-stop={stop}
      style={{ height }}
      className={`absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t border-[var(--line)] bg-[var(--surface)] shadow-[0_-2px_8px_rgb(0_0_0/0.08)] ${
        dragH === null ? "transition-[height] duration-200 ease-out motion-reduce:transition-none" : ""
      }`}
    >
      <div
        ref={headRef}
        className="shrink-0 touch-none select-none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {/* 24 px tall to save room; the ::before makes the target 44 px, reaching over the sheet's edge. */}
        <button
          type="button"
          aria-label={stop === "peek" ? "Open the panel" : "Close the panel"}
          aria-expanded={stop !== "peek"}
          onClick={() => onStop(tapStop(stop))}
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            e.stopPropagation(); // arrow keys also nudge the selected piece
            onStop(stepStop(stop, e.key === "ArrowUp" ? 1 : -1));
          }}
          className="relative flex h-6 w-full cursor-pointer items-center justify-center before:absolute before:inset-x-1/4 before:-top-5 before:bottom-0 before:content-['']"
        >
          <span aria-hidden="true" className="h-1 w-10 rounded-full bg-[var(--field-border)]" />
        </button>
        {header}
      </div>
      <div ref={bodyRef} inert={closed} onBlur={onBlur} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
        {children}
      </div>
      <div ref={safeRef} aria-hidden="true" className="h-[env(safe-area-inset-bottom)] shrink-0" />
    </section>
  );
}
