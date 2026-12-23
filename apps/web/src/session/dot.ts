// What is seen of a recording from the board (docs/specs/session-recorder.md, steps S1 and S3): the ringed red dot and the
// time elapsed in the top bar, a press on them stopping, then what became of it, with the window that reads it one
// press away. Plain DOM, beside the interface: nothing of it is rendered again, and it comes with the recorder alone.
import { openSessions } from './open.js';
import './recorder.css';

/** How long what is said stays, in ms: longer when there is something to press. */
const SAID_MS = 8_000;
const OFFERED_MS = 20_000;
const EVERY_MS = 1_000;

/**
 * elapsed
 *
 * Args:    ms
 * Returns: a time as a clock counts it, "3:12", "1:02:09"
 */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  const two = (value: number): string => String(value).padStart(2, '0');
  const [hours, minutes] = [Math.floor(seconds / 3_600), Math.floor(seconds / 60) % 60];

  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds % 60)}`
    : `${String(minutes)}:${two(seconds % 60)}`;
}

// In the top bar, before the buttons at its end; over the board where there is none (the interface hidden, another
// page). React draws the bar again without it, or anew: it is put back at the next second
function settle(dot: HTMLElement): void {
  const space = document.querySelector('.top-bar-space');

  if (space) {
    if (dot.previousElementSibling !== space) {
      space.after(dot);
    }
  } else if (dot.parentElement !== document.body) {
    document.body.append(dot);
  }

  dot.classList.toggle('session-dot-alone', !space);
}

/**
 * showDot
 *
 * Args:    since: when the recording began (performance.now()); onStop: the dot pressed
 * Returns: what takes it away
 */
export function showDot(since: number, onStop: () => void): () => void {
  const dot = document.createElement('button');
  const time = document.createElement('span');
  dot.type = 'button';
  dot.className = 'session-dot';
  dot.title = 'Recording this session: press to stop (Ctrl+Alt+S)';
  dot.setAttribute('aria-label', 'Stop recording this session');
  dot.append(time);
  // The board keeps the keyboard, as with the bar's other buttons
  dot.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  dot.addEventListener('click', onStop);
  const tick = (): void => {
    settle(dot);
    time.textContent = elapsed(performance.now() - since);
  };
  tick();
  const timer = window.setInterval(tick, EVERY_MS);

  return () => {
    window.clearInterval(timer);
    dot.remove();
  };
}

let shown: { note: HTMLElement; timer: number } | undefined;

/**
 * say
 *
 * Args:    words: what became of a recording, shown for a moment; id: the recording, offered to be opened; about:
 *          a second line
 * Returns: changes the second line, once more is known
 */
export function say(words: string, id?: string, about = ''): (about: string) => void {
  if (shown) {
    clearTimeout(shown.timer);
    shown.note.remove();
  }

  const note = document.createElement('div');
  const text = document.createElement('div');
  const title = document.createElement('strong');
  const line = document.createElement('span');
  const close = (): void => {
    note.remove();
  };
  const button = (name: string, className: string, run: () => void): HTMLButtonElement => {
    const made = document.createElement('button');
    made.type = 'button';
    made.className = className;
    made.textContent = name;
    made.addEventListener('click', () => {
      close();
      run();
    });
    return made;
  };
  note.className = 'session-said';
  text.setAttribute('role', 'status');
  title.textContent = words;
  line.textContent = about;
  text.append(title, line);
  note.append(text);

  if (id !== undefined) {
    note.append(
      button('Open', 'session-said-open', () => {
        openSessions(id);
      }),
    );
  }

  const cross = button('×', 'session-said-close', () => undefined);
  cross.setAttribute('aria-label', 'Close');
  cross.title = 'Close';
  note.append(cross);
  document.body.append(note);
  shown = { note, timer: window.setTimeout(close, id === undefined ? SAID_MS : OFFERED_MS) };

  return (next) => {
    line.textContent = next;
  };
}
