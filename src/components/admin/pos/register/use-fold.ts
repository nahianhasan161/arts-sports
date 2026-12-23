import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "pos:fold";

/** Whether a part of the bill panel is folded away. Remembered on this device. */
export function useFold(part: string): [boolean, (folded: boolean) => void] {
  const key = `pos:fold:${part}`;
  const folded = useSyncExternalStore(subscribe, () => read(key), () => false);
  const set = useCallback(
    (next: boolean) => {
      memory.set(key, next);
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // Private mode: kept for this visit only.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );
  return [folded, set];
}

const memory = new Map<string, boolean>();

function read(key: string) {
  const known = memory.get(key);
  if (known !== undefined) return known;
  let saved = false;
  try {
    saved = localStorage.getItem(key) === "1";
  } catch {
    // No storage: start unfolded.
  }
  memory.set(key, saved);
  return saved;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}
