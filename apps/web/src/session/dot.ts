// The red dot shown while a session is recorded, a press on it stopping, and what is said once it stops
// (docs/specs/session-recorder.md, step S1). Plain DOM, beside the interface: nothing of it is rendered again.
import './recorder.css';

/** How long what is said stays, in ms. */
const SAID_MS = 8_000;

/**
 * showDot
 *
 * Args:    onStop: the dot pressed
 * Returns: what takes it away
 */
export function showDot(onStop: () => void): () => void {
  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'session-dot';
  dot.title = 'Recording this session: press to stop';
  dot.setAttribute('aria-label', 'Stop recording this session');
  dot.addEventListener('click', onStop);
  document.body.append(dot);

  return () => {
    dot.remove();
  };
}

/**
 * say
 *
 * Args:    words: what became of a recording, shown for a moment
 */
export function say(words: string): void {
  const said = document.createElement('p');
  said.className = 'session-said';
  said.setAttribute('role', 'status');
  said.textContent = words;
  document.body.append(said);
  setTimeout(() => {
    said.remove();
  }, SAID_MS);
}
