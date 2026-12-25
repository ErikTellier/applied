// The foot of the pages' tree: "On this page", a folded row that opens the layers under it
// (docs/specs/layers-and-modes.md, item 20; docs/specs/one-simple-app.md, item 7). The layers' own code is
// fetched when they are first opened; whether they are is remembered.
import { useState, type ReactElement } from 'react';
import type { BoardEngine } from '../../board/board-engine.js';
import { ChevronIcon } from '../icons.js';
import { loadedOnce } from '../loaded.js';
import './layers-foot.css';

const KEY = 'applied.layers';

const layers = loadedOnce(() => import('./layers.js').then((module) => module.LayersPanel));

// Whether they were open; a browser that keeps nothing starts folded
function kept(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'open';
  } catch {
    return false;
  }
}

/**
 * LayersFoot
 *
 * Args:    engine; page: the page shown, by its id; saves: the last change of the board known
 * Returns: the row, and the layers once it is open
 */
export function LayersFoot(props: {
  engine: BoardEngine;
  page: number;
  saves: number;
}): ReactElement {
  const [open, setOpen] = useState(kept);

  return (
    <>
      <button
        type="button"
        className="layers-foot"
        aria-expanded={open}
        title={open ? 'Hide the layers of the page' : 'Show the layers of the page'}
        onClick={() => {
          setOpen(!open);

          try {
            window.localStorage.setItem(KEY, open ? 'folded' : 'open');
          } catch {
            // A browser that keeps nothing: open until the page is closed
          }
        }}
      >
        <ChevronIcon up={!open} />
        On this page
      </button>
      {open && <layers.Slot {...props} />}
    </>
  );
}
