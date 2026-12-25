// The inspector's header (docs/specs/layers-and-modes.md, item 9): the name of what is selected, or
// the page's, its kind with its icon under it, against the window's edge, after the button that hides
// the panel, on the board's side: the mirror of the tree's header. As high as it and the top bar, and kept at the top while the panel scrolls.
import type { ReactElement } from 'react';
import { InspectorButton } from '../shell/panel-buttons.js';

/**
 * PanelHead
 *
 * Args:    icon, name, kind: what the panel is about; onHide: hides the panel
 * Returns: the header
 */
export function PanelHead({
  icon,
  name,
  kind,
  onHide = () => undefined,
}: {
  icon: ReactElement;
  name: string;
  kind: string;
  onHide?: (() => void) | undefined;
}): ReactElement {
  return (
    <div className="shell-insp-head">
      <InspectorButton className="insp-icon-button" shown press={onHide} />
      <div className="shell-insp-heading">
        <h2 className="shell-insp-name" title={name}>
          {name}
        </h2>
        <p className="shell-insp-kind">
          {icon}
          <span>{kind}</span>
        </p>
      </div>
    </div>
  );
}
