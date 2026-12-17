// The inspector's header (docs/specs/layers-and-modes.md, item 9): the name of what is selected, or
// the page's, its kind with its icon under it, against the window's edge, after the button that hides
// the panel and the switch between Simplified and Advanced, on the board's side: the mirror of the
// tree's header. Play is beside the switch, in Advanced alone (docs/specs/variables-and-prefabs.md,
// item 34). As high as it and the top bar, and kept at the top while the panel scrolls.
import { useContext, type ReactElement } from 'react';
import { useSimplified } from '../shell/mode.js';
import { InspectorButton, ModeSwitch, PlayButton } from '../shell/panel-buttons.js';
import { PlayContext } from './play-sections.js';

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
  const simplified = useSimplified();
  const play = useContext(PlayContext);

  return (
    <div className="shell-insp-head">
      <InspectorButton className="insp-icon-button" shown press={onHide} />
      <ModeSwitch className="insp-icon-button" />
      {!simplified && play && (
        <PlayButton
          className="insp-icon-button"
          press={() => {
            play.start();
          }}
        />
      )}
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
