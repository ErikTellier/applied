// How the Session window says things (docs/specs/session-recorder.md, items 9 to 14): a duration, a moment of
// the session, a size, and a finding of the report in the few words of a line of the list. Nothing is
// calculated nor ranked here: the report (session.report.ts) did it.
import { RECORDER } from '@applied/contracts/session-figures';
import type { Finding } from '@applied/contracts/session-report';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const MEGABYTE = 2 ** 20;

/**
 * duration
 *
 * Args:    ms
 * Returns: it as read at a glance: "0.3 ms", "38 ms", "1.84 s", "2 min 5 s"
 */
export function duration(ms: number): string {
  if (Math.abs(ms) < 9.95) {
    return `${ms.toFixed(ms !== 0 && !Number.isInteger(ms) ? 1 : 0)} ms`;
  }

  if (Math.abs(ms) < SECOND - 0.5) {
    return `${ms.toFixed(0)} ms`;
  }

  // Two decimals up to a minute, whose seconds would otherwise round to sixty
  if (Math.abs(ms) < MINUTE - 5) {
    return `${(ms / SECOND).toFixed(2)} s`;
  }

  const seconds = Math.round(ms / SECOND);

  return `${String(Math.floor(seconds / 60))} min ${String(seconds % 60)} s`;
}

/**
 * clock
 *
 * Args:    ms: since the session's start; digits: of a second
 * Returns: the moment: "4:31", "4:31.206", "1:02:09"
 */
export function clock(ms: number, digits = 0): string {
  const unit = 10 ** digits;
  // Without digits a second begun is that second; with some, the nearest
  const parts = digits === 0 ? Math.floor(ms / SECOND + 1e-6) : Math.round((ms * unit) / SECOND);
  const whole = Math.max(0, parts);
  const seconds = (whole / unit) % 60;
  const minutes = Math.floor(whole / unit / 60);
  const said = seconds.toFixed(digits).padStart(digits === 0 ? 2 : 3 + digits, '0');

  return ms < HOUR
    ? `${String(minutes)}:${said}`
    : `${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}:${said}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/**
 * day
 *
 * Args:    at: ms since the epoch
 * Returns: "Wed 23 Dec, 14:12", at this PC's time
 */
export function day(at: number): string {
  const date = new Date(at);
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${String(DAYS[date.getDay()])} ${String(date.getDate())} ${String(MONTHS[date.getMonth()])}, ${String(date.getHours())}:${minutes}`;
}

/** A whole number with its thousands apart: "130,076". */
export const count = (value: number): string => Math.round(value).toLocaleString('en-US');

/**
 * size
 *
 * Args:    bytes
 * Returns: "486 MB", "41 KB"
 */
export function size(bytes: number): string {
  if (bytes >= 9.95 * MEGABYTE) {
    return `${count(bytes / MEGABYTE)} MB`;
  }

  return bytes >= MEGABYTE
    ? `${(bytes / MEGABYTE).toFixed(1)} MB`
    : `${count(Math.ceil(bytes / 1024))} KB`;
}

// What a person was doing, by the kind of the action (session-recorder.md lists them)
const DOING: Record<string, string> = {
  move: 'moving',
  resize: 'resizing',
  rotate: 'rotating',
  arrow: 'drawing an arrow',
  label: 'moving a label',
  select: 'selecting',
  draw: 'drawing',
  drag: 'dragging',
  pan: 'panning',
  zoom: 'zooming',
  scroll: 'scrolling',
  slide: 'moving a slider',
  turn: 'turning a surface',
  click: 'clicking',
  type: 'typing',
  nudge: 'nudging',
  delete: 'deleting',
  undo: 'undoing',
  redo: 'redoing',
  copy: 'copying',
  cut: 'cutting',
  paste: 'pasting',
  shortcut: 'pressing a shortcut',
  key: 'pressing a key',
  'open board': 'opening the board',
  'open page': 'opening a page',
};

/**
 * doing
 *
 * Args:    action: a kind of action, or an opening's name; undefined for nothing
 * Returns: "zooming"
 */
export const doing = (action: string | undefined): string =>
  action === undefined
    ? 'nothing was asked'
    : ((Object.hasOwn(DOING, action) ? DOING[action] : undefined) ?? `doing "${action}"`);

/**
 * shortRoute
 *
 * Args:    name: a span's: "POST /v1/board/{version}/changes"
 * Returns: "POST …/changes": the method and the last name of the route; any other name as it is
 */
export function shortRoute(name: string): string {
  const [, method, path] = /^([A-Z]+) (\/v1\/\S+)$/u.exec(name) ?? [];
  const words = path?.split('/').filter((part) => part !== '' && !part.startsWith('{')) ?? [];

  return method === undefined || words.length < 2
    ? name
    : `${method} ${words.length > 2 ? '…' : '/v1'}/${String(words.at(-1))}`;
}

/** What a late frame, or a finding of late frames, was seen during; undefined for nothing asked. */
export const actionOf = ({ name }: Pick<Finding, 'name'>): string | undefined =>
  /^late frames during "([^"]+)"/u.exec(name)?.[1];

/** The part of a cause to correct: the longest that is not the recorder's own. */
const mainPart = ({ parts }: Pick<Finding, 'parts'>): Finding['parts'][number] | undefined =>
  parts.find((part) => part.what !== RECORDER);

/**
 * FindingWords
 *
 * Usage:  a finding in the list.
 * Fields: title; why (its cause); big (its longest time, or how many); felt (whether the person waited for it
 *         or saw it)
 */
export interface FindingWords {
  title: string;
  why: string;
  big: string;
  felt: boolean;
}

/**
 * findingWords
 *
 * Args:    finding: of the report
 * Returns: it in the words of the list
 */
export function findingWords(finding: Finding): FindingWords {
  const { kind, name, count: many, worst, times } = finding;
  const main = mainPart(finding);
  const why = main === undefined ? '' : `${duration(main.ms)} ${main.what}`;
  const longest = duration(worst);
  const times2 = many > 1 ? `, ${String(many)} times` : '';

  if (kind === 'frames') {
    const action = actionOf(finding);
    const when = action === undefined ? 'while nothing was asked' : `while ${doing(action)}`;
    const least = times.at(-1)?.time ?? worst;

    return many > 1
      ? {
          title: `Frames were late ${when}`,
          why: `${main?.what ?? 'no cause recorded'}, ${range(least, worst)} each`,
          big: `${String(many)} frames`,
          felt: true,
        }
      : { title: `A frame was late ${when}`, why, big: longest, felt: true };
  }

  if (kind === 'wait') {
    const what = /"([^"]+)"/u.exec(name)?.[1] ?? name;
    const title = what.startsWith('open board')
      ? 'The board was slow to open'
      : what.startsWith('open page')
        ? `${many > 1 ? 'Pages were' : 'A page was'} slow to open`
        : `The screen was slow to answer ${doing(what.replace(/^action /u, ''))}`;

    return { title, why, big: longest, felt: true };
  }

  const asked = name.replace(/,.*$/u, '');
  const title = /^(GET|HEAD) /u.test(asked)
    ? 'A read was slow'
    : /^[A-Z]+ /u.test(asked)
      ? 'A write was slow'
      : `The server was long to ${asked}`;

  return { title: `${title}${times2}`, why, big: longest, felt: false };
}

// "17 to 24 ms", the unit said once when it is the same
function range(least: number, most: number): string {
  const [from, to] = [duration(least), duration(most)];
  const unit = / m?s$/u;

  return from === to
    ? to
    : unit.exec(from)?.[0] === unit.exec(to)?.[0]
      ? `${from.replace(unit, '')} to ${to}`
      : `${from} to ${to}`;
}
