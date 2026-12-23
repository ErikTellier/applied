// The stats overlay (docs/specs/whiteboard-engine.md, functionality 6, engine-optimisation.md and
// inspector.md, Key functionality 11), shown with `?stats` at the window's bottom left, over the notebook's lists: the
// frames and the time spent drawing them, what the frame draws, what is loaded, the saving and
// the poll, the view and the pointer, the selection, in sections that open and close. The frame
// interval is the time between two animation frames, as the benchmark measures it. While it
// shows, the editing API is `window.__board`, the selection `window.__selection` and the Pencil
// `window.__pencil` (docs/specs/pencil.md)
// (docs/specs/selection.md), for the tests, the bench and the console.
import type { VariableActions } from './variables.js';
import { useEffect, useState, type ReactElement } from 'react';
import type { BoardEditor } from './board-editor.js';
import type { BoardEngine } from './board-engine.js';
import type { Pencil } from './pencil.js';
import type { BoardDatabase } from '../database/board-database.js';
import type { Selection } from './selection.js';
import { frameFigures, statSections, TimedRing, type StatSection } from './stats-figures.js';
import { StatsPanel } from './stats-sections.js';

declare global {
  interface Window {
    /** The editing API, while the stats overlay shows. */
    __board?: BoardEditor | undefined;
    /** The selection, while the stats overlay shows. */
    __selection?: Selection | undefined;
    /** The Pencil, while the stats overlay shows. */
    __pencil?: Pencil | undefined;
    /** The variables' and colours' actions, while the stats overlay shows (the bench drives them). */
    __variables?: VariableActions | undefined;
    /** The tables of the page shown, once there, while the stats overlay shows. */
    __database?: (() => BoardDatabase | undefined) | undefined;
  }
}

// How often the overlay refreshes its figures
const REFRESH_MS = 250;

// The JavaScript heap, where the browser gives it (Chromium's `performance.memory`)
const heapBytes = (): number | undefined =>
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

// The figures now, read from the engine
function sectionsOf(
  engine: BoardEngine,
  intervals: TimedRing,
  draws: TimedRing,
  now: number,
): StatSection[] {
  const shell = engine.shell.get();
  const { description, editor, selection } = engine;

  return statSections({
    now,
    frames: frameFigures(intervals, draws, now),
    stats: engine.stats,
    view: engine.view,
    viewport: engine.viewport,
    zoom: shell.zoom,
    pointer: engine.pointer,
    heapBytes: heapBytes(),
    save: shell.save,
    sending: editor.sending,
    retry: editor.retry,
    lastSyncAt: engine.lastSyncAt,
    pollFailing: engine.pollFailing,
    history: { undo: engine.history.undoCount, redo: engine.history.redoCount },
    board: { version: description.version, seq: description.seq, baked: description.baked },
    tool: shell.tool,
    selected: selection.selected.size,
    hovered: selection.hovered,
    editing: selection.editing,
  });
}

/**
 * StatsOverlay
 *
 * Args:    engine: the running engine
 * Returns: the overlay, at the bottom left
 */
export function StatsOverlay({ engine }: { engine: BoardEngine }): ReactElement {
  const [sections, setSections] = useState(() =>
    sectionsOf(engine, new TimedRing(), new TimedRing(), performance.now()),
  );

  useEffect(() => {
    const intervals = new TimedRing();
    const draws = new TimedRing();
    let frame = 0;
    let last = performance.now();
    let lastShown = last;
    let lastDraw = engine.stats.drawAt;

    const tick = (now: number): void => {
      intervals.push(now, now - last);
      last = now;

      if (engine.stats.drawAt !== lastDraw) {
        lastDraw = engine.stats.drawAt;
        draws.push(now, engine.stats.drawMs);
      }

      if (now - lastShown >= REFRESH_MS) {
        setSections(sectionsOf(engine, intervals, draws, now));
        lastShown = now;
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [engine]);

  useEffect(() => {
    window.__board = engine.editor;
    window.__selection = engine.selection;
    window.__pencil = engine.pencil;
    window.__variables = engine.variables;
    window.__database = () => engine.database;

    return () => {
      window.__board = undefined;
      window.__selection = undefined;
      window.__pencil = undefined;
      window.__variables = undefined;
      window.__database = undefined;
    };
  }, [engine]);

  return <StatsPanel sections={sections} />;
}
