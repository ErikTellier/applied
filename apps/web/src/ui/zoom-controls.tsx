// The zoom controls (docs/specs/interface-shell.md, Key functionality 1 and 5): floating at the
// window's bottom right, −, the zoom in percent, which fits the board when pressed (the design's
// "Tout voir"), and +.
import type { ReactElement } from 'react';

/**
 * ZoomControls
 *
 * Args:
 *   - zoom:         the view's zoom, in percent, rounded
 *   - onOut, onIn:  zoom out, in, a step
 *   - onFitAll:     the whole board in view
 *
 * Returns: the controls
 */
export function ZoomControls({
  zoom,
  onOut,
  onIn,
  onFitAll,
}: {
  zoom: number;
  onOut: () => void;
  onIn: () => void;
  onFitAll: () => void;
}): ReactElement {
  return (
    <div className="zoom-controls" role="group" aria-label="Zoom">
      <button type="button" className="zoom-step" aria-label="Dézoomer" onClick={onOut}>
        −
      </button>
      <button
        type="button"
        className="zoom-percent"
        aria-label={`Tout voir (zoom actuel ${String(zoom)} %)`}
        title="Tout voir (Maj+1)"
        onClick={onFitAll}
      >
        {zoom} %
      </button>
      <button type="button" className="zoom-step" aria-label="Zoomer" onClick={onIn}>
        +
      </button>
    </div>
  );
}
