// The page's own buttons at the board's corner, beside the levels (docs/specs/database-diagram.md, items 15,
// 17 and 18): the marks, with how many there are and their list; what is planned alone, what is to go alone;
// and Arrange. Icons, each named by its tooltip. What there is nothing of has no button: a page in order
// shows Arrange alone. Plain elements, as the levels' (levels.ts).
import type { PageMark } from '../api/database.js';
import { iconButton, lineBox, showPressed } from './levels.js';
import type { Shown } from './states.js';

// On 16 by 16: a word with a wave under it; a table in dashes; one struck; tables put in order
const MARKS =
  'M3.5 9.5 6 3h1l2.5 6.5M4.4 7.5h4.2M2 13c1-1.6 2-1.6 3 0s2 1.6 3 0 2-1.6 3 0 2 1.6 3 0';
const PLANNED =
  'M2.5 5V3.5h2M7 3.5h2M11.5 3.5h2V5M13.5 7v2M13.5 11v1.5h-2M9 12.5H7M4.5 12.5h-2V11M2.5 9V7';
const REMOVE = 'M2.5 3.5h11v9h-11zM2.5 6.5h11M5.5 11l5-3';
const ARRANGE = 'M2.5 2.5h4v5h-4zM2.5 10h4v3.5h-4zM9.5 2.5h4V6h-4zM9.5 8.5h4v5h-4z';

/** What the buttons read and do; how many things there are of each state. */
export interface CornerHost {
  marks: () => readonly PageMark[];
  go: (mark: PageMark) => void;
  states: () => Readonly<Record<Shown, number>>;
  shown: () => Shown | undefined;
  show: (state: Shown | undefined) => void;
  arrange: () => Promise<unknown>;
}

const STATES: readonly { state: Shown; path: string; name: string }[] = [
  { state: 'planned', path: PLANNED, name: 'Show only what is planned' },
  { state: 'remove', path: REMOVE, name: 'Show only what is to be removed' },
];

/**
 * PageCorner
 *
 * Usage:  `element` beside the levels; update() when the page, its marks or the state shown change;
 *         destroy() with the board.
 */
export class PageCorner {
  readonly element = document.createElement('div');
  private readonly marks: HTMLButtonElement;
  private readonly count = document.createElement('span');
  private readonly states: HTMLElement;
  private readonly buttons: { state: Shown; button: HTMLButtonElement }[];
  private readonly list = document.createElement('div');
  private readonly marksBox: HTMLElement;
  private readonly abort = new AbortController();
  // The marks listed, for the list to be made again only when they change
  private listed: readonly PageMark[] = [];

  constructor(private readonly host: CornerHost) {
    Object.assign(this.element.style, { display: 'flex', gap: '6px', position: 'relative' });
    this.marks = iconButton('', MARKS, () => {
      this.open(this.list.hidden === true);
    });
    Object.assign(this.marks.style, { display: 'flex', width: 'auto', padding: '0 7px 0 6px' });
    Object.assign(this.count.style, { marginLeft: '4px', font: '500 11px/1 inherit' });
    this.count.style.fontSize = '11px';
    this.marks.style.alignItems = 'center';
    this.marks.setAttribute('aria-expanded', 'false');
    this.marks.append(this.count);
    this.marksBox = lineBox('Marks');
    this.marksBox.append(this.marks);

    this.buttons = STATES.map(({ state, path, name }) => ({
      state,
      button: iconButton(name, path, () => {
        host.show(host.shown() === state ? undefined : state);
      }),
    }));
    this.states = lineBox('State shown');
    this.states.append(...this.buttons.map(({ button }) => button));

    const arrange = iconButton('Arrange the tables by their relations', ARRANGE, () => {
      arrange.disabled = true;
      arrange.style.opacity = '0.4';
      void host.arrange().finally(() => {
        arrange.disabled = false;
        arrange.style.opacity = '';
      });
    });
    const arranging = lineBox('Arrange');
    arranging.append(arrange);

    this.list.hidden = true;
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', 'What may be a slip');
    Object.assign(this.list.style, {
      position: 'absolute',
      // Over the levels of the tables selected
      zIndex: '1',
      top: '38px',
      right: '0',
      width: '300px',
      maxHeight: 'min(420px, 60vh)',
      overflowY: 'auto',
      padding: '4px',
      border: '1px solid var(--color-line)',
      borderRadius: 'var(--radius-md)',
      background: 'var(--color-surface)',
      boxShadow: '0 6px 20px rgb(0 0 0 / 0.12)',
    });
    this.element.append(this.marksBox, this.states, arranging, this.list);

    const { signal } = this.abort;
    this.element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.list.hidden) {
        event.stopPropagation();
        this.open(false);
        this.marks.focus();
      }
    });
    // Elsewhere, the list is done with
    window.addEventListener(
      'pointerdown',
      (event) => {
        if (!(event.target instanceof Node && this.element.contains(event.target))) {
          this.open(false);
        }
      },
      { signal, capture: true },
    );
  }

  update(): void {
    const { host } = this;
    const marks = host.marks();
    const counts = host.states();
    const shown = host.shown();
    const underlined = marks.filter((mark) => mark.underlined).length;
    const name =
      underlined === 0 ? 'What is not said yet' : `What may be a slip: ${String(underlined)}`;
    this.marksBox.style.display = marks.length === 0 ? 'none' : 'flex';
    this.count.textContent = underlined === 0 ? '' : String(underlined);
    this.marks.title = name;
    this.marks.setAttribute('aria-label', name);
    showPressed(this.marks, !this.list.hidden);

    for (const { state, button } of this.buttons) {
      button.style.display = counts[state] > 0 ? 'grid' : 'none';
      showPressed(button, shown === state);
    }

    this.states.style.display = counts.planned + counts.remove > 0 ? 'flex' : 'none';

    if (marks.length === 0) {
      this.open(false);
    } else if (!this.list.hidden) {
      this.fill(marks);
    }
  }

  destroy(): void {
    this.abort.abort();
    this.element.remove();
  }

  private open(on: boolean): void {
    if (on === !this.list.hidden) {
      return;
    }

    if (on) {
      this.fill(this.host.marks());
    }

    this.list.hidden = !on;
    this.marks.setAttribute('aria-expanded', String(on));
    showPressed(this.marks, on);
  }

  // A line each: the slips, then under a rule what is only not said
  private fill(marks: readonly PageMark[]): void {
    const same =
      marks.length === this.listed.length &&
      marks.every((mark, at) => mark.text === this.listed[at]?.text);

    if (same) {
      this.listed = marks;
      return;
    }

    this.listed = marks;
    const lines = (underlined: boolean): HTMLElement[] =>
      marks
        .map((mark, at) => ({ mark, at }))
        .filter(({ mark }) => mark.underlined === underlined)
        .map(({ mark, at }) => {
          const line = document.createElement('button');
          line.type = 'button';
          line.textContent = mark.text;
          Object.assign(line.style, {
            display: 'block',
            width: '100%',
            padding: '6px 8px',
            border: '0',
            borderRadius: '6px',
            background: 'transparent',
            color: underlined ? 'var(--color-text)' : 'var(--color-muted)',
            font: 'inherit',
            fontSize: '12px',
            textAlign: 'left',
            overflowWrap: 'anywhere',
            cursor: 'pointer',
          });
          line.addEventListener('pointerenter', () => {
            line.style.background = 'var(--color-accent-soft)';
          });
          line.addEventListener('pointerleave', () => {
            line.style.background = 'transparent';
          });
          line.addEventListener('click', () => {
            const now = this.listed[at];

            if (now) {
              this.host.go(now);
            }
          });
          return line;
        });
    const slips = lines(true);
    const unsaid = lines(false);
    const rule = document.createElement('div');
    Object.assign(rule.style, {
      height: '1px',
      margin: '4px 8px',
      background: 'var(--color-line)',
    });
    this.list.replaceChildren(
      ...slips,
      ...(slips.length > 0 && unsaid.length > 0 ? [rule] : []),
      ...unsaid,
    );
  }
}
