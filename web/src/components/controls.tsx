"use client";

import React from "react";
import { underline } from "./plant/marks";
import { useEvent } from "./hooks";

/** The knife cut that marks where you are. */
export function Cut({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`cut ${className}`}
      viewBox="0 0 60 2.6"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={underline(60)} fill="var(--key)" />
    </svg>
  );
}

/** A native select that reads as a word in a sentence. */
export function WordSelect({
  label,
  value,
  onChange,
  options,
  changed = false,
  disabled,
  children,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  changed?: boolean;
  disabled?: boolean;
  /** What to show in place of the chosen option's own words. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`word ${className}`} data-changed={changed || undefined}>
      <span aria-hidden="true">
        {children ?? options.find(([v]) => v === value)?.[1] ?? value}
      </span>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
}

export function WordToggle({
  on,
  onChange,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="word"
      aria-pressed={on}
      data-changed={on || undefined}
      onClick={() => onChange(!on)}
    >
      {children}
    </button>
  );
}

/** Views and filters as words with counts. */
export function Words<T extends string>({
  label,
  value,
  onChange,
  items,
  scroll = false,
  brief = [],
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  items: [T, string, number][];
  scroll?: boolean;
  /** Where there's little room: these show their count only when chosen. */
  brief?: T[];
}) {
  return (
    <div role="group" aria-label={label} className={scroll ? "words scrolls" : "words"}>
      {items.map(([key, text, count]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          data-none={count === 0 || undefined}
          onClick={() => onChange(key)}
        >
          {text}{" "}
          <span className={value !== key && brief.includes(key) ? "sr-only" : "count"}>{count.toLocaleString("en-US")}</span>
          {value === key && <Cut />}
        </button>
      ))}
    </div>
  );
}

/** Opens a native dialog on mount. The browser keeps focus inside it and gives
    it back on closing. */
export function Dialog({
  className,
  label,
  onClose,
  children,
}: {
  className: string;
  label: string;
  /** Asked to close by Escape or a click outside. */
  onClose: () => void;
  children: React.ReactNode;
}) {
  const close = useEvent(onClose);
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const el = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!el.open) el.showModal();
    return () => {
      el.close();
      opener?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
