// The card that says in full what a table, a column, an enum's value or a relation is for, beside what the
// pointer rests on (docs/specs/database-diagram.md, open question 1): the board shows none of
// it, and a real comment has 170 letters or more. A plain element over the board, its texts set as texts:
// they are what a person or an agent wrote. What it says is worked out apart from the page (cardOf), so that
// it is unit tested.
import {
  fullName,
  namedAt,
  type RelationDef,
  type TableDef,
  type ViewDef,
} from '@applied/contracts/database';
import { STATE_WORDS, typeLabel, typeRows } from '@applied/contracts/database-layout';
import type { May } from './focus.js';
import type { Pointed, Sign } from './hover.js';
import { ICONS, type IconName } from './icons.js';
import type { DatabaseModel } from './model.js';

/** What a card says: a name, what is said small beside it, what it is for, short facts under it, and what a
 * table's signs stand for, each a line after its icon. */
export interface Card {
  title: string;
  detail: string;
  text: string;
  facts: readonly string[];
  signs?: readonly { icon: IconName; text: string }[];
}

/** What a role lit may do on the block pointed at. */
interface Allowed {
  role: string;
  may: readonly May[];
}

// The lines a table's signs take at most, each of the two
const MOST_SIGNS = 4;
// A condition longer than this is cut on its view
const LONG = 60;

const DELETIONS = {
  '': '',
  restrict: 'A deletion is refused while a row points at it',
  cascade: 'A deletion takes the rows that point at it',
  setNull: 'A deletion empties the columns that point at it',
  setDefault: 'A deletion gives the columns that point at it their default',
} as const;

// What a table's or a view's triggers, or the rules on its rows, guarantee, a line each: in its own card, the sentence alone,
// or the name where none is written; asked for by the sign itself, the name first
function signsOf(
  table: TableDef | ViewDef,
  sign: Sign,
  named: boolean,
): NonNullable<Card['signs']> {
  const icon: IconName = sign === 'triggers' ? 'bolt' : 'shield';
  const filtered = table.kind === 'table' && table.filtered;
  const list = sign === 'triggers' ? table.triggers : filtered ? table.policies : [];
  const lines = list.slice(0, MOST_SIGNS).map(({ name, purpose }) => ({
    icon,
    text: purpose === '' ? name : named ? `${name}: ${purpose}` : purpose,
  }));
  const more = list.length - lines.length;

  return [
    ...lines,
    ...(more > 0 ? [{ icon, text: `and ${String(more)} more` }] : []),
    ...(sign === 'filtered' && filtered && list.length === 0
      ? [{ icon, text: 'No rule on its rows: nobody reads them' }]
      : []),
  ];
}

const said = (facts: readonly string[]): string[] => facts.filter((fact) => fact !== '');

/**
 * cardOf
 *
 * Args:    pointed: what is under the pointer; model: the page's; near: whether the block shows
 *          its texts at this zoom; allowed: what the role lit may do there, shown in the place of the signs
 * Returns: what the card says, undefined when the board already shows it all
 */
export function cardOf(
  pointed: Pointed,
  model: DatabaseModel,
  near: boolean,
  allowed?: Allowed,
): Card | undefined {
  if (pointed.kind === 'relation') {
    return relationCard(pointed.key, model);
  }

  const { key, part } = pointed;
  const table = model.tables.get(key)?.def;

  if (table) {
    const column =
      'column' in part ? table.columns.find(({ id }) => id === part.column) : undefined;

    if (column) {
      const facts = said([
        STATE_WORDS[column.state],
        column.increment ? 'Counts by itself' : '',
        column.default === '' ? '' : `Default: ${column.default}`,
        column.check === '' ? '' : `Check: ${column.check}`,
      ]);

      return near && column.purpose === '' && facts.length === 0
        ? undefined
        : { title: column.name, detail: typeLabel(column), text: column.purpose, facts };
    }

    if (near && !allowed && (part.part === 'triggers' || part.part === 'filtered')) {
      return {
        title: part.part === 'triggers' ? 'Triggers' : 'Rows filtered',
        detail: part.part === 'filtered' && table.forced ? 'for its owner too' : '',
        text: '',
        facts: [],
        signs: signsOf(table, part.part, true),
      };
    }

    const signs = [...signsOf(table, 'triggers', false), ...signsOf(table, 'filtered', false)];

    return near && table.purpose === '' && signs.length === 0 && !allowed
      ? undefined
      : {
          title: fullName(table),
          detail: `${String(table.columns.length)} columns`,
          text: table.purpose,
          facts: said([STATE_WORDS[table.state], mayFact(allowed)]),
          signs,
        };
  }

  const view = model.views.get(key)?.def;

  if (view) {
    const column =
      part.part === 'value'
        ? view.columns[part.at - (typeRows(view).length - view.columns.length)]
        : undefined;

    if (column) {
      return near && column.purpose === ''
        ? undefined
        : { title: column.name, detail: typeLabel(column), text: column.purpose, facts: [] };
    }

    const signs = signsOf(view, 'triggers', near && part.part === 'triggers');

    if (near && !allowed && part.part === 'triggers') {
      return { title: 'Triggers', detail: '', text: '', facts: [], signs };
    }

    // Its first line alone is on the block, cut when it is long
    const cut = view.condition.length > LONG || view.condition.includes('\n');

    return near && view.purpose === '' && !cut && signs.length === 0 && !allowed
      ? undefined
      : {
          title: fullName(view),
          detail: 'View',
          text: view.purpose,
          facts: said([
            STATE_WORDS[view.state],
            near && !cut ? '' : view.condition,
            mayFact(allowed),
          ]),
          signs,
        };
  }

  const type = model.types.get(key)?.def;

  if (!type) {
    return undefined;
  }

  const value = type.kind === 'enum' && part.part === 'value' ? type.values[part.at] : undefined;

  if (value) {
    return near && value.purpose === ''
      ? undefined
      : { title: value.name, detail: fullName(type), text: value.purpose, facts: [] };
  }

  const facts = said([STATE_WORDS[type.state], type.kind === 'type' ? type.check : '']);

  return near && type.purpose === ''
    ? undefined
    : {
        title: fullName(type),
        detail: type.kind === 'type' ? typeLabel(type) : `${String(type.values.length)} values`,
        text: type.purpose,
        facts,
      };
}

// "report may read, change on some columns"
const mayFact = (allowed: Allowed | undefined): string =>
  allowed
    ? `${allowed.role} may ${allowed.may
        .map(({ does, partly }) => (partly ? `${does} on some columns` : does))
        .join(', ')}`
    : '';

function relationCard(key: string, model: DatabaseModel): Card | undefined {
  const link = model.relations.get(key);
  const from = link && model.tables.get(link.from)?.def;
  const to = link && model.tables.get(link.to)?.def;

  if (!link || !from || !to) {
    return undefined;
  }

  const { def } = link;
  const names = (table: typeof from, side: 0 | 1): string => {
    const columns = def.pairs.map(
      (pair) => table.columns.find(({ id }) => id === pair[side])?.name ?? '',
    );
    // The schema is left out where the name alone says which
    const tables = [...model.tables.values()].map((one) => one.def);
    const name = namedAt(table.name, tables) === -1 ? fullName(table) : table.name;
    return columns.length === 1 ? `${name}.${columns[0] ?? ''}` : `${name} (${columns.join(', ')})`;
  };

  return {
    title: `${names(from, 0)} → ${names(to, 1)}`,
    detail: endsOf(def),
    text: def.purpose,
    facts: said([
      STATE_WORDS[def.state],
      def.unenforced ? 'Not enforced: no foreign key guarantees it' : '',
      DELETIONS[def.onDelete],
    ]),
  };
}

const endsOf = ({ fromEnd, toEnd }: RelationDef): string => `${fromEnd} to ${toEnd}`;

// Its width, the room between it and what it is beside, and from the board's edges, in CSS pixels
const WIDTH = 300;
const APART = 26;
const EDGE = 10;

/**
 * PurposeCard
 *
 * Usage:  show() with what to say and the box it is beside, in CSS pixels of the board's element; hide();
 *         destroy() with the board. It takes no pointer: what is under it stays in reach.
 */
export class PurposeCard {
  private readonly root = document.createElement('div');

  constructor(private readonly host: HTMLElement) {
    const { root } = this;
    root.setAttribute('role', 'tooltip');
    root.dataset['testid'] = 'purpose-card';
    root.hidden = true;
    Object.assign(root.style, {
      position: 'absolute',
      zIndex: '3',
      boxSizing: 'border-box',
      width: 'max-content',
      maxWidth: `${String(WIDTH)}px`,
      padding: '10px 12px',
      border: '1px solid var(--color-line)',
      borderRadius: 'var(--radius-md)',
      background: 'var(--color-surface)',
      boxShadow: 'var(--shadow-bar)',
      color: 'var(--color-text)',
      font: '400 13px/1.45 var(--font-ui)',
      overflowWrap: 'anywhere',
      pointerEvents: 'none',
    });
    host.append(root);
  }

  show(card: Card, beside: { x: number; y: number; width: number; height: number }): void {
    const { root, host } = this;
    const line = (text: string, style: Partial<CSSStyleDeclaration>): HTMLElement => {
      const element = document.createElement('div');
      element.textContent = text;
      Object.assign(element.style, style);
      return element;
    };
    const muted = { color: 'var(--color-muted)', fontSize: 'var(--text-xs)' };
    const head = line(card.title, { fontWeight: '600' });
    const detail = document.createElement('span');
    detail.textContent = card.detail;
    Object.assign(detail.style, { ...muted, fontWeight: '400', marginLeft: '8px' });
    head.append(detail);
    root.replaceChildren(
      head,
      ...(card.text === '' ? [] : [line(card.text, { marginTop: '4px', whiteSpace: 'pre-line' })]),
      ...(card.signs ?? []).map(({ icon, text }) => {
        const row = line('', { ...muted, display: 'flex', gap: '7px', marginTop: '6px' });
        row.append(iconOf(icon), line(text, { minWidth: '0' }));
        return row;
      }),
      ...card.facts.map((fact) => line(fact, { ...muted, marginTop: '4px' })),
    );
    root.hidden = false;
    // Right of it, else left, else under it; within the board
    const { offsetWidth: width, offsetHeight: height } = root;
    const right = beside.x + beside.width + APART;
    const left = beside.x - APART - width;
    const fits = right + width + EDGE <= host.clientWidth;
    const x = fits ? right : left >= EDGE ? left : beside.x;
    const y = fits || left >= EDGE ? beside.y : beside.y + beside.height + EDGE;
    const within = (at: number, size: number, room: number): number =>
      Math.round(Math.max(EDGE, Math.min(at, room - size - EDGE)));
    root.style.left = `${String(within(x, width, host.clientWidth))}px`;
    root.style.top = `${String(within(y, height, host.clientHeight))}px`;
  }

  hide(): void {
    this.root.hidden = true;
  }

  destroy(): void {
    this.root.remove();
  }
}

const SVG = 'http://www.w3.org/2000/svg';

// An icon as the interface's are, in the colour of the text it is beside
function iconOf(name: IconName): SVGSVGElement {
  const icon = document.createElementNS(SVG, 'svg');
  const path = document.createElementNS(SVG, 'path');
  const said = {
    width: '13',
    height: '13',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };

  for (const [attribute, value] of Object.entries(said)) {
    icon.setAttribute(attribute, value);
  }

  Object.assign(icon.style, { flex: 'none', marginTop: '3px' });
  path.setAttribute('d', ICONS[name]);
  icon.append(path);
  return icon;
}
