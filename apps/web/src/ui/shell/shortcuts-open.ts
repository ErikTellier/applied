// What opens the list of shortcuts (docs/specs/one-simple-app.md, item 33), for whoever has it: the project's
// menu, Ctrl+K, and its key, Ctrl+/, listened to from here as the recorder's is (session/commands.ts). It comes
// with the menu's lines, once the board is shown: the first script carries nothing of it. The list is drawn
// beside the app, whose own state has nothing to do with it.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

let closeList: (() => void) | undefined;

/**
 * openShortcuts
 *
 * Purpose: the list shown over the window until Escape or a press beside it, the keyboard then given back
 *          to where it was, else to the board
 */
export async function openShortcuts(): Promise<void> {
  const { ShortcutsList } = await import('./shortcuts-list.js');

  if (closeList) {
    return;
  }

  const had = document.activeElement;
  const place = document.createElement('div');
  const root = createRoot(place);
  document.body.append(place);
  closeList = () => {
    closeList = undefined;
    root.unmount();
    place.remove();
    const back =
      had instanceof HTMLElement && had.isConnected && had !== document.body
        ? had
        : document.querySelector<HTMLElement>('.board-area canvas');
    back?.focus({ preventScroll: true });
  };
  root.render(createElement(ShortcutsList, { onClose: closeList }));
}

const leave = new AbortController();

window.addEventListener(
  'keydown',
  (event) => {
    // By what it writes too: some keyboards have it on another key, with Shift
    if (event.ctrlKey && !event.altKey && (event.key === '/' || event.code === 'Slash')) {
      event.preventDefault();
      event.stopPropagation();

      if (closeList) {
        closeList();
      } else {
        void openShortcuts();
      }
    }
  },
  // Before the board's own keys, and before a field's
  { capture: true, signal: leave.signal },
);

// Listened to once, whatever the dev server loads again
import.meta.hot?.dispose(() => {
  leave.abort();
});
