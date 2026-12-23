// The Session window opened from the board (docs/specs/session-recorder.md, step S3): a page of its own, that takes
// nothing of the board's thread but its frames. In the desktop app, the shell makes it a window (main.rs).

/**
 * openSessions
 *
 * Args:    id: the recording shown first; the last one without it
 */
export function openSessions(id?: string): void {
  window.open(
    id === undefined ? '/session' : `/session?recording=${encodeURIComponent(id)}`,
    '_blank',
    'noopener',
  );
}
