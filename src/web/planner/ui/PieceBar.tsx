/** The selected piece in short: name, size, status and its actions. Replaces the panel's tabs while a piece is selected. */
import type { ReactNode } from "react";
import type { Placement } from "../../../shared/plan.ts";
import type { CheckResult } from "../geometry.ts";
import { Btn, IconBtn } from "./fields.tsx";
import { shortStatus, type StatusLevel } from "./status.ts";
import { cm } from "./units.ts";

const DOT: Record<StatusLevel, string> = { ok: "bg-[var(--green)]", mid: "bg-[var(--shared)]", bad: "bg-[var(--danger)]" };

export function Dot({ level, className = "" }: { level: StatusLevel; className?: string }) {
  return <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${DOT[level]} ${className}`} />;
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export interface PieceBarProps {
  piece: Placement;
  result: CheckResult;
  onTurn: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDone: () => void;
  /** Phones: opens or closes the editor below the bar; without it (side panel) the editor always shows. */
  onEdit?: () => void;
  editing?: boolean;
}

export function PieceBar({ piece: p, result, onTurn, onDuplicate, onDelete, onDone, onEdit, editing = false }: PieceBarProps) {
  const status = shortStatus(result);
  return (
    <section aria-label={`Selected: ${p.name}`} className="border-b border-[var(--line)] px-4 pb-2 md:pt-3">
      <h2 className="truncate text-sm font-semibold">{p.name}</h2>
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--muted)]">
        <span className="whitespace-nowrap tabular-nums">
          {cm(p.w)} × {cm(p.d)} × {cm(p.h)} cm
        </span>
        <Dot level={status.level} className="ml-1" />
        <span role="status" className={`truncate ${status.level === "bad" ? "text-[var(--danger)]" : status.level === "mid" ? "text-[var(--fg)]" : ""}`}>
          {status.text}
        </span>
      </p>
      <div className="mt-1.5 flex items-center gap-1.5">
        <IconBtn label="Turn 90°" onClick={onTurn}>
          <Icon>
            <path d="M20 4v5h-5" />
            <path d="M19.5 9A8 8 0 1 0 20 13.5" />
          </Icon>
        </IconBtn>
        <IconBtn label="Duplicate" onClick={onDuplicate}>
          <Icon>
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
          </Icon>
        </IconBtn>
        <IconBtn label="Delete" variant="danger" onClick={onDelete}>
          <Icon>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" />
          </Icon>
        </IconBtn>
        <span className="flex-1" />
        {onEdit && (
          <Btn aria-expanded={editing} onClick={onEdit}>
            {editing ? "Hide" : "Edit"}
          </Btn>
        )}
        <Btn variant="primary" onClick={onDone}>
          Done
        </Btn>
      </div>
    </section>
  );
}
