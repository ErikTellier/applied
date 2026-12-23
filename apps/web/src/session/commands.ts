// The recorder's command, for whoever has it: the project's menu, the stats overlay, and its key, Ctrl+Alt+S, listened
// to from here (docs/specs/session-recorder.md, step S3). It comes with the menu's lines, once the board is shown: the
// first script carries nothing of it. The recorder itself is fetched when it is asked for.
import { probe } from './probe.js';

/** The command's key, as it is shown. */
export const SESSION_KEY = 'Ctrl+Alt+S';

/** What the command does now. */
export const sessionCommand = (): string =>
  probe.lap ? 'Stop recording this session' : 'Record this session';

/** Starts a recording, or stops the one under way. */
export function toggleSession(): void {
  void import('./recorder.js').then(({ toggleRecording }) => {
    toggleRecording();
  });
}

const leave = new AbortController();

window.addEventListener(
  'keydown',
  (event) => {
    // By the key's place: with Alt, some keyboards write another letter
    if (
      event.ctrlKey &&
      event.altKey &&
      !event.shiftKey &&
      event.code === 'KeyS' &&
      !event.repeat
    ) {
      event.preventDefault();
      event.stopPropagation();
      toggleSession();
    }
  },
  // Before the board's own keys, and before a field's
  { capture: true, signal: leave.signal },
);

// Fetched anew while it is developed, it would hear the key twice
import.meta.hot?.dispose(() => {
  leave.abort();
});
