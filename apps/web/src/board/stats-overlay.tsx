// The stats overlay (docs/specs/whiteboard-engine.md, functionality 6, and engine-optimisation.md),
// shown with `?stats`: the frame rate and the frame interval, the level of detail, the squares
// drawn and on the board, the chunks loaded, the draw calls, the GPU memory, the view. The frame
// interval is the time between two animation frames, as the benchmark measures it. The live
// bricks and the changes not saved yet (docs/specs/live-layer.md); while it shows, the editing
// API is `window.__board` and the selection `window.__selection` (docs/specs/selection.md), for
// the tests, the bench and the console.
import { useEffect, useState, type ReactElement } from 'react';
import type { BoardEditor } from './board-editor.js';
import type { BoardEngine } from './board-engine.js';
import type { Selection } from './selection.js';

declare global {
  interface Window {
    /** The editing API, while the stats overlay shows. */
    __board?: BoardEditor | undefined;
    /** The selection, while the stats overlay shows. */
    __selection?: Selection | undefined;
  }
}

// How often the overlay refreshes its figures
const REFRESH_MS = 250;

const MS_PER_SECOND = 1000;
const BYTES_PER_MB = 1024 * 1024;

const MODES = { tiles: 'aperçu', squares: 'briques' } as const;

/**
 * StatsOverlay
 *
 * Args:    engine: the running engine
 * Returns: the overlay, in the top-left corner
 */
export function StatsOverlay({ engine }: { engine: BoardEngine }): ReactElement {
  const [interval, setFrameInterval] = useState(0);
  const [, setRefresh] = useState(0);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let sum = 0;
    let count = 0;
    let lastShown = last;

    const tick = (now: number): void => {
      sum += now - last;
      count += 1;
      last = now;

      if (now - lastShown >= REFRESH_MS) {
        setFrameInterval(sum / count);
        setRefresh((value) => value + 1);
        sum = 0;
        count = 0;
        lastShown = now;
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    window.__board = engine.editor;
    window.__selection = engine.selection;

    return () => {
      window.__board = undefined;
      window.__selection = undefined;
    };
  }, [engine]);

  const { view, stats } = engine;
  const fps = interval > 0 ? MS_PER_SECOND / interval : 0;

  return (
    <dl className="stats-overlay" data-testid="stats">
      <dt>Images/s</dt>
      <dd data-stat="fps">{fps.toFixed(0)}</dd>
      <dt>Intervalle</dt>
      <dd data-stat="interval">{interval.toFixed(1)} ms</dd>
      <dt>Mode</dt>
      <dd data-stat="mode" data-value={stats.mode}>
        {MODES[stats.mode]}
      </dd>
      <dt>Briques dessinées</dt>
      <dd data-stat="drawn" data-value={stats.drawnSquares}>
        {stats.drawnSquares.toLocaleString('fr-FR')}
      </dd>
      <dt>Textes dessinés</dt>
      <dd data-stat="texts" data-value={stats.drawnTexts}>
        {stats.drawnTexts.toLocaleString('fr-FR')}
      </dd>
      <dt>Briques du tableau</dt>
      <dd data-stat="total" data-value={stats.totalSquares}>
        {stats.totalSquares.toLocaleString('fr-FR')}
      </dd>
      <dt>Blocs chargés</dt>
      <dd data-stat="chunks" data-value={stats.loadedChunks} data-total={stats.totalChunks}>
        {stats.loadedChunks} / {stats.totalChunks}
      </dd>
      <dt>Briques vivantes</dt>
      <dd data-stat="live" data-value={stats.liveBricks}>
        {stats.liveBricks.toLocaleString('fr-FR')}
      </dd>
      <dt>Modifications en attente</dt>
      <dd data-stat="pending" data-value={stats.pendingChanges}>
        {stats.pendingChanges.toLocaleString('fr-FR')}
      </dd>
      <dt>Appels de dessin</dt>
      <dd data-stat="draw-calls" data-value={stats.drawCalls}>
        {stats.drawCalls}
      </dd>
      <dt>Mémoire GPU</dt>
      <dd data-stat="gpu" data-value={stats.gpuBytes}>
        {(stats.gpuBytes / BYTES_PER_MB).toFixed(1)} Mo
      </dd>
      <dt>Centre</dt>
      <dd data-stat="center" data-x={view.centerX} data-y={view.centerY}>
        {view.centerX.toFixed(0)}, {view.centerY.toFixed(0)}
      </dd>
      <dt>Zoom</dt>
      <dd data-stat="scale" data-scale={view.scale}>
        {view.scale.toPrecision(3)} px/unité
      </dd>
    </dl>
  );
}
