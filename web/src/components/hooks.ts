"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";

/** A callback that never changes identity but always runs the latest code. */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A): R => ref.current(...args), []);
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

export const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The simple view, as set on <html> by the script in layout.tsx. */
export const isSimple = () => document.documentElement.dataset.look === "simple";

/** Typing in a field, or a dialog in front: leave the keys alone. */
export function keysBusy(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return Boolean(
    e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.defaultPrevented ||
      (el &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) ||
      document.querySelector("dialog[open]")
  );
}
