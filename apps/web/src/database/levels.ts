// How much of the tables is shown (docs/specs/database-diagram.md, item 12): the switch at the board's
// corner, beside the zoom. Three icons for the page: everything, the keys and the columns joined, the names
// alone; and while tables are selected, a second line for them: as the page, or one of the three whatever the
// page's. Icons and not words, each named by its tooltip. Plain elements made here, so that a page without a
// database fetches nothing of it.
import type { Level } from '@applied/contracts/database';

// What each shows, drawn on 16 by 16: the table's outline and header, then what is left under it
const HEADER = 'M2.5 3.5h11v3h-11z';
const CHOICES: readonly { level: Level | null; name: string; path: string }[] = [
  { level: null, name: 'as the page', path: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3M6 9.5h4' },
  {
    level: 'all',
    name: 'every column',
    path: `${HEADER}M2.5 6.5v7h11v-7M5 9h6M5 11.2h6`,
  },
  {
    level: 'keys',
    name: 'keys and linked columns',
    path: 'M2.5 2.5h11v3h-11zM8 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0M8 11h4.5v1.6M10.5 11v1.4',
  },
  { level: 'names', name: 'names only', path: 'M2.5 5.5h11v5h-11zM5 8h6' },
];

/** What the switch reads and sets: the page's level, and the selected tables', undefined with none selected
 * and 'mixed' when they differ (null for a table shown as the page). */
export interface LevelHost {
  level: () => Level;
  setLevel: (level: Level) => void;
  tables: () => Level | null | 'mixed' | undefined;
  setTables: (level: Level | null) => void;
}

/**
 * LevelSwitch
 *
 * Usage:  made once in the corner's element; update() when the page, its tables or the selection change;
 *         `shown` false on a page without a table; destroy() with the board.
 */
export class LevelSwitch {
  private readonly root = document.createElement('div');
  private readonly page: Line;
  private readonly tables: Line;

  constructor(
    parent: HTMLElement,
    private readonly host: LevelHost,
  ) {
    const { root } = this;
    Object.assign(root.style, {
      display: 'none',
      position: 'relative',
    });
    this.page = line('Detail of the tables', 'Tables', false, (level) => {
      if (level !== null) {
        host.setLevel(level);
      }
    });
    this.tables = line('Detail of the selected table', 'Selected table', true, host.setTables);
    // Under the page's, which stays where it is when a table is selected
    Object.assign(this.tables.element.style, { position: 'absolute', top: '40px', right: '0' });
    root.append(this.page.element, this.tables.element);
    parent.append(root);
  }

  update(shown: boolean): void {
    this.root.style.display = shown ? 'flex' : 'none';

    if (shown) {
      this.page.show(this.host.level());
      this.tables.show(this.host.tables());
    }
  }

  destroy(): void {
    this.root.remove();
  }
}

interface Line {
  element: HTMLElement;
  show: (level: Level | null | 'mixed' | undefined) => void;
}

// A line of the switch: its icons, the one that holds pressed
function line(
  label: string,
  what: string,
  own: boolean,
  choose: (level: Level | null) => void,
): Line {
  const element = lineBox(label);
  const buttons = CHOICES.filter(({ level }) => own || level !== null).map((choice) => {
    const button = iconButton(`${what}: ${choice.name}`, choice.path, () => {
      choose(choice.level);
    });
    element.append(button);
    return { button, level: choice.level };
  });

  return {
    element,
    show: (held) => {
      element.style.display = held === undefined ? 'none' : 'flex';

      for (const { button, level } of buttons) {
        showPressed(button, level === held);
      }
    },
  };
}

/** A box of buttons, named for who hears the page. */
export function lineBox(label: string): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', label);
  Object.assign(element.style, {
    display: 'flex',
    gap: '2px',
    padding: '2px',
    border: '1px solid var(--color-line)',
    borderRadius: 'var(--radius-md)',
    background: 'var(--color-surface)',
  });
  return element;
}

/** A button of an icon alone, its name in its tooltip. */
export function iconButton(name: string, path: string, press: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = name;
  button.setAttribute('aria-label', name);
  Object.assign(button.style, {
    display: 'grid',
    placeItems: 'center',
    width: '28px',
    height: '26px',
    padding: '0',
    border: '0',
    borderRadius: '6px',
    background: 'transparent',
    color: 'var(--color-muted)',
    cursor: 'pointer',
  });
  button.append(icon(path));
  button.addEventListener('click', press);
  return button;
}

/** A button shown pressed, or not. */
export function showPressed(button: HTMLElement, on: boolean): void {
  button.setAttribute('aria-pressed', String(on));
  button.style.background = on ? 'var(--color-accent-soft)' : 'transparent';
  button.style.color = on ? 'var(--color-accent)' : 'var(--color-muted)';
}

function icon(path: string): SVGSVGElement {
  const space = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(space, 'svg');
  const drawn = document.createElementNS(space, 'path');
  drawn.setAttribute('d', path);

  for (const [name, value] of Object.entries({
    width: '16',
    height: '16',
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.4',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  })) {
    svg.setAttribute(name, value);
  }

  svg.append(drawn);
  return svg;
}
