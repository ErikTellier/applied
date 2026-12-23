// The Session window's icons, the paths of the canvas chosen (docs/specs/session-recorder.md), and the button that
// carries one: its name and its key are in its tooltip, never written in the bar.
import type { ReactElement } from 'react';
import { Icon } from '../ui/icons.js';

const PATHS = {
  list: 'M4 6h16M4 12h16M4 18h16',
  findings: 'M5 7h.01M9 7h11M5 12h.01M9 12h11M5 17h.01M9 17h7',
  timeline: 'M3 6h9M8 12h12M5 18h7M16 18h4',
  table: 'M4 5h16v14H4zM4 10h16M10 10v9',
  compare: 'M7 4v16M17 4v16M3 9h8M13 15h8',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  out: 'M12 15V4M8 8l4-4 4 4M5 14v5h14v-5',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  whole: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  close: 'M6 6l12 12M18 6L6 18',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  warning: 'M12 4l9 16H3zM12 10v4.5M12 17.3v.01',
  noise: 'M5 9.5c3-3 5 2.5 7.5 1s4-2 6.5-1M5 15.5c3-3 5 2.5 7.5 1s4-2 6.5-1',
  swap: 'M7 5L3 9l4 4M3 9h14M17 11l4 4-4 4M21 15H7',
  delete: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
} as const;

export type IconName = keyof typeof PATHS;

/** An icon of the window, in the current colour. */
export const Glyph = ({ name, px = 17 }: { name: IconName; px?: number }): ReactElement => (
  <Icon size={px} view={24} width={1.8}>
    <path d={PATHS[name]} />
  </Icon>
);

/** The recorder's mark: a dot in a ring, known without its colour. */
export const RecordMark = ({ px = 16 }: { px?: number }): ReactElement => (
  <svg aria-hidden="true" width={px} height={px} viewBox="0 0 16 16" className="session-mark">
    <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="8" cy="8" r="3.8" fill="currentColor" />
  </svg>
);

/**
 * IconButton
 *
 * Args:    icon; name: what it does; keys: its key, said in the tooltip; pressed: for one that stays down;
 *          onPress
 * Returns: the button
 */
export function IconButton({
  icon,
  name,
  keys,
  pressed,
  disabled,
  onPress,
}: {
  icon: IconName;
  name: string;
  keys?: string;
  pressed?: boolean;
  disabled?: boolean;
  onPress: () => void;
}): ReactElement {
  const label = keys === undefined ? name : `${name} (${keys})`;

  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onPress}
    >
      <Glyph name={icon} />
    </button>
  );
}
