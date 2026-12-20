// The app's mode (docs/specs/layers-and-modes.md, items 1 to 3): Simplified, the one it starts in,
// shows the settings changed all the time; Advanced shows every one. It is the whole app's, kept in
// this browser and never in the project: it hides settings, it never changes an object. A store of
// its own, so the inspector's sections read it where they are drawn, without each panel passing it.
import { useSyncExternalStore } from 'react';

/** The two modes. */
export type Mode = 'simplified' | 'advanced';

/** Where the mode is remembered, in the browser. */
export const MODE_KEY = 'applied.mode';

const listeners = new Set<() => void>();

// The mode remembered; a browser that keeps nothing starts in Simplified each time
function remembered(): Mode {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'advanced' ? 'advanced' : 'simplified';
  } catch {
    return 'simplified';
  }
}

let current: Mode | undefined;

/**
 * mode
 *
 * Returns: the app's mode
 */
export const mode = (): Mode => (current ??= remembered());

/**
 * setMode
 *
 * Args:    next: the mode to show
 * Purpose: every section reading it is drawn again, and the app opens in it the next time
 */
export function setMode(next: Mode): void {
  if (next === mode()) {
    return;
  }

  current = next;

  try {
    window.localStorage.setItem(MODE_KEY, next);
  } catch {
    // A browser that keeps nothing: the mode holds until the page is closed
  }

  for (const listener of listeners) {
    listener();
  }
}

/**
 * toggleMode
 *
 * Purpose: the switch, Ctrl+Shift+A and Ctrl+K's command: the other mode
 */
export function toggleMode(): void {
  setMode(mode() === 'advanced' ? 'simplified' : 'advanced');
}

/**
 * onMode
 *
 * Args:    listener: called each time the mode changes
 * Returns: what stops it
 */
export const onMode = (listener: () => void): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

/**
 * useSimplified
 *
 * Returns: whether the app is in Simplified; the component is drawn again when that changes
 */
export const useSimplified = (): boolean => useSyncExternalStore(onMode, mode) === 'simplified';
