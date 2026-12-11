import { useId, useState } from "react";
import { Link } from "wouter";
import { usePeople } from "../../api.ts";
import { formatChf, parseChfInput, withScheme } from "../../format.ts";
import type { FurnitureModel } from "../../../shared/plan.ts";
import type { Person } from "../../../shared/types.ts";
import { useDeleteFurniture, useFurniture, useUpdateFurniture } from "../../planner/api.ts";

const FIELD = "min-h-11 w-full rounded-lg border border-[var(--field-border)] bg-transparent px-2.5 py-1.5";
const LABEL = "mb-1 block text-sm text-[var(--muted)]";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-lg px-3 hover:bg-[var(--line)]/40";

const cm = (m: number) => Math.round(m * 100);

/** A coloured footprint, w × d to scale within a 44px box. */
function Footprint({ m }: { m: Pick<FurnitureModel, "w" | "d" | "color"> }) {
  const s = 40 / Math.max(m.w, m.d);
  const w = Math.max(2, m.w * s), d = Math.max(2, m.d * s);
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
      <rect x={(44 - w) / 2} y={(44 - d) / 2} width={w} height={d} rx="2" fill={m.color} stroke="var(--field-border)" />
    </svg>
  );
}

function StatusToggle({ model }: { model: FurnitureModel }) {
  const update = useUpdateFurniture();
  return (
    <div role="radiogroup" aria-label={`Status of ${model.name}`} className="inline-flex rounded-lg border border-[var(--field-border)] text-sm">
      {(["own", "considering"] as const).map((s) => {
        const on = model.status === s;
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={update.isPending}
            onClick={() => !on && update.mutate({ id: model.id, status: s })}
            className={`min-h-11 px-2.5 first:rounded-l-lg last:rounded-r-lg ${on ? "bg-[var(--accent-fill)] text-white" : "text-[var(--muted)]"}`}
          >
            {s === "own" ? "Own" : "Considering"}
          </button>
        );
      })}
    </div>
  );
}

interface Draft {
  name: string; w: string; d: string; h: string; color: string; status: FurnitureModel["status"];
  price: string; url: string; notes: string; owner: string;
}
const toDraft = (m: FurnitureModel): Draft => ({
  name: m.name, w: String(cm(m.w)), d: String(cm(m.d)), h: String(cm(m.h)), color: m.color, status: m.status,
  price: m.priceCents == null ? "" : (m.priceCents / 100).toFixed(2), url: m.url, notes: m.notes,
  owner: m.ownerPersonId == null ? "" : String(m.ownerPersonId),
});

function EditForm({ model, people, onDone }: { model: FurnitureModel; people: Person[]; onDone: () => void }) {
  const update = useUpdateFurniture();
  const [d, setD] = useState(() => toDraft(model));
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setD({ ...d, [k]: e.target.value });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const sizes = [d.w, d.d, d.h].map((v) => Number(v.replace(",", ".")));
    if (sizes.some((v) => !Number.isFinite(v) || v <= 0)) return setError("Sizes must be positive numbers in cm.");
    const price = parseChfInput(d.price);
    if (price === "invalid") return setError("Enter the price like 129.90.");
    if (!d.name.trim()) return setError("The name can't be empty.");
    setError(null);
    update.mutate(
      {
        id: model.id, name: d.name.trim(), w: sizes[0] / 100, d: sizes[1] / 100, h: sizes[2] / 100, color: d.color,
        status: d.status, priceCents: price, url: withScheme(d.url), notes: d.notes,
        ownerPersonId: d.owner === "" ? null : Number(d.owner),
      },
      { onSuccess: onDone, onError: () => setError("Could not save. Check the link and sizes, then try again.") },
    );
  };

  return (
    <form onSubmit={submit} aria-label={`Edit ${model.name}`} className="mt-3 grid grid-cols-2 gap-3 border-t border-[var(--line)] pt-3 md:grid-cols-4">
      <div className="col-span-2">
        <label htmlFor={`${id}-name`} className={LABEL}>Name</label>
        <input id={`${id}-name`} className={FIELD} value={d.name} onChange={set("name")} />
      </div>
      <div className="col-span-2 grid grid-cols-3 gap-2">
        {(["w", "d", "h"] as const).map((k) => (
          <div key={k}>
            <label htmlFor={`${id}-${k}`} className={LABEL}>{{ w: "Width", d: "Depth", h: "Height" }[k]} cm</label>
            <input id={`${id}-${k}`} className={FIELD} inputMode="decimal" value={d[k]} onChange={set(k)} />
          </div>
        ))}
      </div>
      <div>
        <label htmlFor={`${id}-color`} className={LABEL}>Colour</label>
        <input id={`${id}-color`} type="color" className={`${FIELD} p-1`} value={d.color} onChange={set("color")} />
      </div>
      <div>
        <label htmlFor={`${id}-status`} className={LABEL}>Status</label>
        <select id={`${id}-status`} className={FIELD} value={d.status} onChange={set("status")}>
          <option value="own">Own</option>
          <option value="considering">Considering</option>
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-price`} className={LABEL}>Price CHF</label>
        <input id={`${id}-price`} className={FIELD} inputMode="decimal" value={d.price} onChange={set("price")} />
      </div>
      <div>
        <label htmlFor={`${id}-owner`} className={LABEL}>Owner</label>
        <select id={`${id}-owner`} className={FIELD} value={d.owner} onChange={set("owner")}>
          <option value="">Shared</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="col-span-2 md:col-span-4">
        <label htmlFor={`${id}-url`} className={LABEL}>Shop link</label>
        <input id={`${id}-url`} className={FIELD} inputMode="url" value={d.url} onChange={set("url")} />
      </div>
      <div className="col-span-2 md:col-span-4">
        <label htmlFor={`${id}-notes`} className={LABEL}>Notes</label>
        <textarea id={`${id}-notes`} className={FIELD} rows={2} value={d.notes} onChange={set("notes")} />
      </div>
      {error && <p role="alert" className="col-span-2 text-sm text-[var(--danger)] md:col-span-4">{error}</p>}
      <div className="col-span-2 flex justify-end gap-2 md:col-span-4">
        <button type="button" className={BTN} onClick={onDone}>Cancel</button>
        <button type="submit" disabled={update.isPending} className="inline-flex min-h-11 items-center rounded-lg bg-[var(--accent-fill)] px-4 font-medium text-white disabled:opacity-50">
          Save
        </button>
      </div>
    </form>
  );
}

function FurnitureRow({ model, people }: { model: FurnitureModel; people: Person[] }) {
  const remove = useDeleteFurniture();
  const [editing, setEditing] = useState(false);
  const owner = model.ownerPersonId == null ? "Shared" : (people.find((p) => p.id === model.ownerPersonId)?.name ?? "…");
  const onDelete = () => {
    if (window.confirm(`Delete ${model.name} from My furniture? Pieces already placed in rooms stay where they are.`)) remove.mutate(model.id);
  };
  return (
    <li className="rounded-lg border border-[var(--line)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-start gap-3">
        <Footprint m={model} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{model.name}</p>
          <p className="text-sm text-[var(--muted)]">
            {model.kind} · {cm(model.w)} × {cm(model.d)} × {cm(model.h)} cm · {owner}
          </p>
          <p className="text-sm">
            {model.priceCents != null && <span className="mr-3">{formatChf(model.priceCents)}</span>}
            {model.url && (
              <a href={model.url} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">Shop</a>
            )}
          </p>
          {model.notes && <p className="mt-1 line-clamp-2 text-sm text-[var(--muted)]">{model.notes}</p>}
        </div>
        <div className="flex basis-full items-center gap-1 md:basis-auto">
          <StatusToggle model={model} />
          <button type="button" className={`${BTN} ml-auto md:ml-2`} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? "Close" : "Edit"}
          </button>
          <button type="button" aria-label={`Delete ${model.name}`} className={`${BTN} text-[var(--danger)]`} onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>
      {remove.isError && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">Could not delete. Please try again.</p>}
      {editing && <EditForm model={model} people={people} onDone={() => setEditing(false)} />}
    </li>
  );
}

/** `/plan/furniture`: My furniture, the pieces we own or are considering. */
export default function FurnitureManager() {
  const furniture = useFurniture();
  const people = usePeople();
  const list = [...(furniture.data ?? [])].sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "own" ? -1 : 1));
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/plan" aria-label="Back to the floor plan" className="-ml-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded text-xl">
          ←
        </Link>
        <h1 className="text-xl font-semibold">My furniture</h1>
      </div>
      <p className="text-sm text-[var(--muted)]">
        New pieces come from an agent with the <code className="whitespace-nowrap">add-furniture</code> skill, or from the room planner with “Save to
        My furniture”. Here you can correct them, mark what you own, or remove them.
      </p>
      {furniture.isPending ? (
        <p className="text-[var(--muted)]">Loading…</p>
      ) : furniture.isError ? (
        <p role="alert">Could not load My furniture.</p>
      ) : list.length === 0 ? (
        <p className="text-[var(--muted)]">No furniture yet.</p>
      ) : (
        <ul className="space-y-2">
          {list.map((m) => <FurnitureRow key={m.id} model={m} people={people.data ?? []} />)}
        </ul>
      )}
    </div>
  );
}
