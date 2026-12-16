// The inspector's header (docs/specs/layers-and-modes.md, item 9): the name of what is selected, or
// the page's, its kind with its icon under it, then the switch between Simplified and Advanced and
// the button that hides the panel. As high as the tree's header and the top bar, and kept at the
// top while the panel scrolls.
import type { ReactElement } from 'react';
import { InspectorButton, ModeSwitch } from '../shell/panel-buttons.js';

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
      <div className="shell-insp-heading">
        <h2 className="shell-insp-name" title={name}>
          {name}
        </h2>
        <p className="shell-insp-kind">
          {icon}
          <span>{kind}</span>
        </p>
      </div>
      <ModeSwitch className="insp-icon-button" />
      <InspectorButton className="insp-icon-button" shown press={onHide} />
    </div>
  );
}
