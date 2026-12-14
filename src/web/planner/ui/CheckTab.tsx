/** The Check tab: the design check's score and its rules, and the small scores that lead to it. */
import { designScore, type DesignCheckItem, type DesignStatus } from "../designCheck.ts";
import { H2, Note } from "./fields.tsx";

const DOT: Record<DesignStatus, string> = { ok: "bg-[var(--green)]", mid: "bg-[var(--shared)]", bad: "bg-[var(--danger)]" };
const LABEL: Record<DesignStatus, string> = { ok: "Good", mid: "Worth a look", bad: "Problem" };

const worstOf = (items: readonly DesignCheckItem[]): DesignStatus =>
  items.some((i) => i.status === "bad") ? "bad" : items.some((i) => i.status === "mid") ? "mid" : "ok";

export function CheckTab({ items }: { items: DesignCheckItem[] | null }) {
  if (!items) return <Note>Checking the layout…</Note>;
  const { good, total } = designScore(items);
  const bad = items.filter((i) => i.status === "bad").length;
  const mid = items.filter((i) => i.status === "mid").length;
  const rest = [bad && `${bad} ${bad === 1 ? "problem" : "problems"}`, mid && `${mid} worth a look`].filter(Boolean).join(" · ");
  return (
    <div className="pb-7">
      <H2>Design check</H2>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="text-base font-semibold tabular-nums">
          {good} of {total} good
        </span>
        {rest && <span className="text-[var(--muted)]">{rest}</span>}
      </p>
      <Note>Rules of thumb from interior design, for the room as it is now.</Note>
      <ul className="mt-3 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--surface)]">
        {items.map((r, i) => (
          <li key={`${r.title}-${i}`} className="px-3 py-2 text-sm">
            <div className="flex items-baseline gap-2">
              <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${DOT[r.status]}`} />
              <span className="min-w-0 flex-1 font-medium break-words">{r.title}</span>
              <span className="shrink-0 text-xs text-[var(--muted)]">{LABEL[r.status]}</span>
            </div>
            <p className="mt-0.5 pl-[18px] break-words">{r.detail}</p>
            {r.source ? <p className="mt-0.5 pl-[18px] text-xs break-words text-[var(--muted)]">{r.source}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small "7/12" chip that opens the Check tab; colour follows the worst status. */
export function ScoreChip({ items, onOpen, className = "" }: { items: DesignCheckItem[] | null; onOpen: () => void; className?: string }) {
  if (!items) return null;
  const { good, total } = designScore(items);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Design check: ${good} of ${total} good. Open the Check tab`}
      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-2.5 text-xs text-[var(--fg)] tabular-nums ${className}`}
    >
      <span aria-hidden="true" className={`size-2.5 rounded-full ${DOT[worstOf(items)]}`} />
      {good}/{total}
    </button>
  );
}

/** The score next to the Check tab's label. */
export function TabScore({ items }: { items: DesignCheckItem[] }) {
  const { good, total } = designScore(items);
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-normal tabular-nums">
      <span aria-hidden="true" className={`size-2 rounded-full ${DOT[worstOf(items)]}`} />
      <span className="sr-only">, </span>
      {good}/{total}
      <span className="sr-only"> good</span>
    </span>
  );
}
