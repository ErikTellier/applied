// The list of shortcuts (docs/specs/one-simple-app.md, item 33): a dialog with every key of the app in its
// groups, from Ctrl+/, Ctrl+K and the project's menu. Fetched when it is first opened.
import type { ReactElement } from 'react';
import { shortcutGroups } from './shortcuts.js';
import { Dialog } from './versions.js';
import './shortcuts-list.css';

// A key's caps: "Ctrl+Shift+G" is three, and the plus of "Ctrl++" is one
const capsOf = (keys: string): string[] => keys.split(/\+(?=.)/u);

/**
 * ShortcutsList
 *
 * Args:    onClose: Escape, or a press beside it
 * Returns: the dialog
 */
export function ShortcutsList({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <Dialog title="Keyboard shortcuts" wide onClose={onClose}>
      <div className="shortcuts">
        {shortcutGroups().map(({ title, lines }) => (
          <section key={title} aria-label={title}>
            <h3>{title}</h3>
            <dl>
              {lines.map(({ name, keys }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {keys.map((one) => (
                      <span key={one} className="shortcuts-key">
                        {capsOf(one).map((cap) => (
                          <kbd key={cap}>{cap}</kbd>
                        ))}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
