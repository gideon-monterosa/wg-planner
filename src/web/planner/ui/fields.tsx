/** Small form pieces shared by the planner panels: 44 px targets, the app's tokens, dark mode. */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type BtnVariant = "default" | "primary" | "danger" | "on";

const VARIANT: Record<BtnVariant, string> = {
  default: "border-[var(--field-border)] bg-transparent text-[var(--fg)] hover:bg-[var(--line)]/40",
  primary: "border-[var(--accent-fill)] bg-[var(--accent-fill)] font-medium text-white",
  danger: "border-[var(--field-border)] bg-transparent text-[var(--danger)] hover:bg-[var(--line)]/40",
  on: "border-[var(--accent-fill)] bg-[var(--accent-fill)] text-white",
};

export function Btn({ variant = "default", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  return (
    <button
      type="button"
      {...rest}
      className={`min-h-11 cursor-pointer rounded-lg border px-3 text-sm disabled:cursor-default disabled:opacity-40 ${VARIANT[variant]} ${className}`}
    />
  );
}

/** A square 44 px button holding an icon; `label` names it for screen readers and the tooltip. */
export function IconBtn({ label, variant = "default", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; variant?: BtnVariant }) {
  return <Btn variant={variant} aria-label={label} title={label} {...rest} className={`inline-flex min-w-11 items-center justify-center !px-2 ${className}`} />;
}

/** One choice out of a few, like the Own / Considering switch on the My furniture page. */
export function Segmented<T extends string>({ label, options, value, onChange, className = "" }: { label: string; options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`inline-flex overflow-hidden rounded-lg border border-[var(--field-border)] bg-[var(--surface)] ${className}`}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`min-h-11 flex-1 cursor-pointer px-3 text-sm whitespace-nowrap focus-visible:-outline-offset-2 ${value === v ? "bg-[var(--accent-fill)] text-white" : "text-[var(--fg)] hover:bg-[var(--line)]/40"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A button that asks "tap again" before acting (the artifact's two-tap confirm). */
export function ConfirmBtn({ onConfirm, confirmLabel, children, variant = "danger", ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & { onConfirm: () => void; confirmLabel: string; variant?: BtnVariant }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);
  return (
    <Btn
      variant={variant}
      {...rest}
      onClick={() => {
        if (sure) {
          setSure(false);
          onConfirm();
        } else setSure(true);
      }}
    >
      {sure ? confirmLabel : children}
    </Btn>
  );
}

export const inputCls =
  "min-h-11 w-full rounded-lg border border-[var(--field-border)] bg-[var(--bg)] px-2 text-base text-[var(--fg)] disabled:opacity-50";

/**
 * A text or number field that commits on blur or Enter (like the artifact's `change` events), and follows its
 * value from outside while it isn't being edited.
 */
export function Field({
  label,
  value,
  onCommit,
  type = "number",
  step,
  disabled,
  title,
  maxLength,
  className = "",
}: {
  label: ReactNode;
  value: string | number;
  onCommit: (v: string) => void;
  type?: "number" | "text";
  step?: number;
  disabled?: boolean;
  title?: string;
  maxLength?: number;
  className?: string;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(String(value));
  }, [value]);
  const commit = () => {
    editing.current = false;
    if (text !== String(value)) onCommit(text);
  };
  return (
    <label htmlFor={id} className={`flex min-w-0 flex-1 flex-col gap-1 text-xs text-[var(--muted)] ${className}`}>
      {label}
      <input
        id={id}
        type={type}
        inputMode={type === "number" ? "decimal" : undefined}
        step={step}
        disabled={disabled}
        title={title}
        maxLength={maxLength}
        value={text}
        onFocus={() => (editing.current = true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(String(value));
            editing.current = false;
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={inputCls}
      />
    </label>
  );
}

export function H2({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`mt-4 mb-2 text-base font-semibold first:mt-1 ${className}`}>{children}</h2>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="my-1.5 text-sm text-[var(--muted)]">{children}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-[var(--field-border)] p-3 text-sm text-[var(--muted)]">{children}</div>;
}

export function Check({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="size-5 accent-[var(--accent-fill)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
