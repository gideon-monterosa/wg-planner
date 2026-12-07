/** The Check tab: the design check's cards (the artifact's renderCheck) and the score chip. */
import { designScore, type DesignCheckItem, type DesignStatus } from "../designCheck.ts";
import { H2, Note } from "./fields.tsx";

const BORDER: Record<DesignStatus, string> = {
  ok: "border-l-[#3a9a4a]",
  mid: "border-l-[#ff7a00]",
  bad: "border-l-[#c0281b]",
};
const LABEL: Record<DesignStatus, string> = { ok: "Good", mid: "Worth a look", bad: "Problem" };

export function CheckTab({ items }: { items: DesignCheckItem[] | null }) {
  if (!items) return <Note>Checking the layout…</Note>;
  const { good, total } = designScore(items);
  return (
    <div className="pb-7">
      <H2>
        Design check · {good} of {total} good
      </H2>
      <Note>Live rules from interior-design guides, applied to what’s in the room right now. Orange = worth a look, red = a real problem.</Note>
      <ul className="m-0 list-none p-0">
        {items.map((r, i) => (
          <li key={`${r.title}-${i}`} className={`my-2 rounded-r-lg border-l-4 bg-[var(--line)]/40 px-2.5 py-[7px] ${BORDER[r.status]}`}>
            <span className="sr-only">{LABEL[r.status]}: </span>
            <b className="block text-sm">{r.title}</b>
            <span className="block text-[13.5px]">{r.detail}</span>
            {r.source ? <small className="mt-0.5 block text-xs text-[var(--muted)]">{r.source}</small> : null}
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
  const worst: DesignStatus = items.some((i) => i.status === "bad") ? "bad" : items.some((i) => i.status === "mid") ? "mid" : "ok";
  const dot = worst === "bad" ? "bg-[#c0281b]" : worst === "mid" ? "bg-[#ff7a00]" : "bg-[#3a9a4a]";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Design check: ${good} of ${total} good. Open the Check tab`}
      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 px-2.5 text-xs text-[var(--fg)] tabular-nums ${className}`}
    >
      <span aria-hidden="true" className={`size-2.5 rounded-full ${dot}`} />
      {good}/{total}
    </button>
  );
}

/** The score next to the Check tab's label on phones, where the toolbar has no room for the score chip. */
export function TabScore({ items }: { items: DesignCheckItem[] }) {
  const { good, total } = designScore(items);
  const worst: DesignStatus = items.some((i) => i.status === "bad") ? "bad" : items.some((i) => i.status === "mid") ? "mid" : "ok";
  const dot = worst === "bad" ? "bg-[#c0281b]" : worst === "mid" ? "bg-[#ff7a00]" : "bg-[#3a9a4a]";
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-normal tabular-nums min-[640px]:hidden">
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      <span className="sr-only">, </span>
      {good}/{total}
      <span className="sr-only"> good</span>
    </span>
  );
}
