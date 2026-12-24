// What the hand does on a database page, over the board (docs/specs/database-diagram.md, items 5 to 7 and
// 11): the text being written, exactly where it is read, with the types proposed; the column being added;
// the row that follows the pointer and the line that says where it lands; the
// relation to come and the column it would make. HTML over the canvas, placed again at each frame while
// there is any of it; with none, no frame is asked for. What each does is the desk's (database/editing/).
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { ColumnDef, Level } from '@applied/contracts/database';
import {
  BARE,
  EDGE,
  HEADER,
  ROW,
  textWidth,
  typeLabel,
  type Box,
} from '@applied/contracts/database-layout';
import { boardToScreen, type Point } from '../../board/camera.js';
import { newView } from '../../database/behaviour-edits.js';
import type { DatabaseDesk, DeskState, Drag } from '../../database/editing/desk.js';
import type { Face, Field, Way } from '../../database/editing/fields.js';
import { splitType, typesOffered, type TypeChoice } from '../../database/editing/types-offered.js';
import { ICONS, kindIcon, type IconName } from '../../database/icons.js';
import { layoutOf, sizeOf } from '../../database/model.js';
import { PathIcon } from '../shell/dock-icons.js';
import { RelationBar } from './relation-bar.js';
import { TableBar } from './table-bar.js';
import './database-layer.css';

// What stands around a field's text: its border and its padding, so that the text stays where it is read
const AROUND = 5;
// The least width of a type being typed, from the drawing, and of what starts empty
const TYPE_MIN = 62;
const EMPTY_MIN = 90;
// The room kept around the list of types, in pixels, and under it, where the dock is
const EDGE_PX = 8;
const DOCK_PX = 74;

/**
 * DatabaseLayer
 *
 * Args:    desk: the page's
 * Returns: what is over the board now; nothing when there is nothing to show
 */
export function DatabaseLayer({ desk }: { desk: DatabaseDesk }): ReactElement | null {
  const state = useSyncExternalStore(desk.subscribe, desk.get);
  const { field, drag, relating, making, coming } = state;
  const bar = relating ? (
    <RelationBar desk={desk} relating={relating} />
  ) : (
    making && <TableBar desk={desk} making={making} />
  );

  if (!field && !drag && !coming) {
    return bar ?? null;
  }

  return (
    <>
      {bar}
      <div className="db-layer">
        {field && 'column' in field && field.column === null && (
          <NewRow desk={desk} field={field} state={state} />
        )}
        {field?.of === 'value' && <NewValue desk={desk} field={field} />}
        {field && <FieldOver key={openedAs(field)} desk={desk} field={field} state={state} />}
        {coming && <ComingView desk={desk} at={coming} level={state.model.level} />}
        {drag?.kind === 'column' && <MovedColumn desk={desk} drag={drag} state={state} />}
        {drag?.kind === 'relation' && <ComingRelation desk={desk} drag={drag} state={state} />}
      </div>
    </>
  );
}

// Each opening of a text is a field of its own, though it be of the same one: the row to come after
// another starts empty
const openings = new WeakMap<Field, number>();
let opened = 0;
const openedAs = (field: Field): number => {
  let at = openings.get(field);

  if (at === undefined) {
    opened += 1;
    at = opened;
    openings.set(field, at);
  }

  return at;
};

const boxStyle = ({ x, y, width, height }: Box): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
});

const rowOf = (desk: DatabaseDesk, state: DeskState, table: string, column: number): Box | null => {
  const block = desk.block(table);

  return block?.def.kind === 'table'
    ? (layoutOf(block.def, state.model.level, desk.linked(table)).rows.find(
        (one) => one.column === column,
      )?.box ?? null)
    : null;
};

// Placed again before each frame is painted, as long as it is there: the view may move at any time
function useFollowing(place: () => void): void {
  const latest = useRef(place);

  useLayoutEffect(() => {
    latest.current = place;
    place();
  });

  useLayoutEffect(() => {
    let frame = 0;
    const follow = (): void => {
      latest.current();
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);

    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);
}

const moveTo = (element: HTMLElement | null, at: Point, scale: number): void => {
  const transform = `translate(${String(at.x)}px, ${String(at.y)}px) scale(${String(scale)})`;

  if (element && element.style.transform !== transform) {
    element.style.transform = transform;
  }
};

// What is drawn in a block's own units, from its corner, as large as the board shows it
function OverBlock({
  desk,
  block,
  children,
}: {
  desk: DatabaseDesk;
  block: string;
  children: ReactNode;
}): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  useFollowing(() => {
    const at = desk.block(block);

    if (at) {
      moveTo(element.current, boardToScreen(desk.view, desk.viewport, at), desk.view.scale);
    }
  });

  return (
    <div ref={element} className="db-over">
      {children}
    </div>
  );
}

// A row that is not there yet, under its table: the column being added
function NewRow({
  desk,
  field,
  state,
}: {
  desk: DatabaseDesk;
  field: Field;
  state: DeskState;
}): ReactElement | null {
  const block = desk.block(field.key);
  const other = desk.face({
    of: field.of === 'column' ? 'type' : 'column',
    key: field.key,
    column: null,
  });

  const face = desk.face(field);

  return block && face ? (
    <OverBlock desk={desk} block={field.key}>
      <NewCard top={face.box.y} width={block.width} block={block.height} />
      {other && <Written face={other} />}
      {field.of === 'column' && state.row.type === '' && (
        <span
          className="db-hint"
          style={{ top: face.box.y, height: ROW, right: -block.width + 11 }}
        >
          type
        </span>
      )}
    </OverBlock>
  ) : null;
}

// The card made one row longer: over its last line, or under a card without a row yet
const NewCard = ({
  top,
  width,
  block,
}: {
  top: number;
  width: number;
  block: number;
}): ReactElement => (
  <div
    className={top < block ? 'db-new-row' : 'db-new-row alone'}
    style={boxStyle({ x: 0, y: top, width, height: ROW + EDGE })}
  />
);

// The same for an enum: the value being added, under the last; nothing for one it has
function NewValue({ desk, field }: { desk: DatabaseDesk; field: Field }): ReactElement | null {
  const block = desk.block(field.key);
  const face = desk.face(field);

  return block && face && face.box.y >= block.height - EDGE ? (
    <OverBlock desk={desk} block={field.key}>
      <NewCard top={face.box.y} width={block.width} block={block.height} />
    </OverBlock>
  ) : null;
}

// A text as its row draws it
function Written({ face }: { face: Face }): ReactElement {
  return (
    <span
      className={face.right ? 'db-written right' : 'db-written'}
      style={{ ...boxStyle(face.box), fontSize: face.size, fontWeight: face.weight }}
    >
      {face.text}
    </span>
  );
}

const NAMES: Record<Field['of'], string> = {
  name: 'Name',
  schema: 'Schema',
  column: 'Column name',
  type: 'Column type',
  value: 'Value',
  base: 'Type',
  check: 'Rule',
};

// The text being written
function FieldOver({
  desk,
  field,
  state,
}: {
  desk: DatabaseDesk;
  field: Field;
  state: DeskState;
}): ReactElement | null {
  // Written again as the zoom changes: the board's letters grow when it is reduced
  const [scale, setScale] = useState(desk.view.scale);
  useFollowing(() => {
    if (desk.view.scale !== scale) {
      setScale(desk.view.scale);
    }
  });
  const face = desk.face(field);
  const [was] = useState(face?.text ?? '');
  const [text, setText] = useState(was);
  const typed = field.of === 'type' || field.of === 'base';
  const offered = typesOffered(
    text === was ? '' : text,
    [...state.model.types.values()]
      .filter(({ key }) => key !== desk.block(field.key)?.key)
      .map(({ def }) => def),
  );
  // The choice the arrows went to, forgotten as the text changes
  const [moved, setMoved] = useState<number | undefined>(undefined);
  const taken = moved ?? offered.taken;
  const element = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    element.current?.focus({ preventScroll: true });
    element.current?.select();
  }, []);

  // As high as what is written in it
  useLayoutEffect(() => {
    const area = element.current;

    if (face?.lines && area) {
      area.style.height = '0';
      area.style.height = `${String(area.scrollHeight + 3)}px`;
    }
  }, [face?.lines, text]);

  if (!face) {
    return null;
  }

  // The text a way out keeps: the type chosen, with the length typed after it
  const said = (choice?: TypeChoice): string => {
    const one =
      choice ??
      (typed && (text !== was || moved !== undefined) ? offered.choices[taken] : undefined);
    return one && one.from !== 'typed'
      ? typeLabel({ type: one.word, size: splitType(text).size })
      : text;
  };
  const leave = (way: Way, choice?: TypeChoice): void => {
    desk.write(field, said(choice), way);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    const arrow = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;

    if (event.key === 'Escape') {
      desk.giveUp();
    } else if (event.key === 'Enter' && !(face.lines && event.shiftKey)) {
      leave('enter');
    } else if (event.key === 'Tab') {
      leave(event.shiftKey ? 'back' : 'tab');
    } else if (arrow !== 0 && typed) {
      const count = offered.choices.length;

      if (count > 0) {
        setMoved((Math.max(taken, arrow > 0 ? -1 : 0) + arrow + count) % count);
      }
    } else if (arrow !== 0 && !face.lines) {
      leave(arrow < 0 ? 'up' : 'down');
    } else {
      // Typed in the field alone, but for the keys of the whole window (Ctrl+K)
      if (!event.ctrlKey && !event.metaKey) {
        event.stopPropagation();
      }

      return;
    }

    event.preventDefault();
    event.stopPropagation();
  };

  const { box, size, weight, right, lines } = face;
  // The widths are known in two weights: the semi-bold's is enough for the medium
  const bold = weight > 400;
  const line = Math.round(size * 1.3);
  const height = lines ? line + 2 * AROUND - 4 : Math.min(box.height - 2, line + 2 * AROUND - 2);
  const width =
    Math.max(
      lines
        ? box.width
        : Math.max(
            right ? TYPE_MIN : was === '' ? EMPTY_MIN : 0,
            Math.min(box.width, textWidth(was, size, bold)),
          ),
      lines ? 0 : textWidth(text, size, bold) + 2,
    ) +
    2 * AROUND;
  const style: CSSProperties = {
    left: right ? box.x + box.width + AROUND - width : box.x - AROUND,
    top: box.y + (box.height - (lines ? line + 2 * AROUND - 4 : height)) / 2,
    width,
    height,
    fontSize: size,
    fontWeight: weight,
    lineHeight: `${String(line)}px`,
    // Several lines start at the top: the first is where the one line drawn is
    ...(lines ? { paddingTop: AROUND - 3.5, paddingBottom: AROUND - 3.5 } : {}),
    textAlign: right ? 'right' : 'left',
  };
  const props = {
    ref: element,
    className: 'db-field',
    'aria-label': NAMES[field.of],
    spellCheck: false,
    autoComplete: 'off',
    value: text,
    style,
    onKeyDown,
    onChange: (event: { target: { value: string } }): void => {
      setText(event.target.value);
      setMoved(undefined);
    },
    onBlur: (event: { target: Element }): void => {
      // The window left alone: the field is still the one written in when it comes back
      if (document.activeElement !== event.target) {
        desk.write(field, text);
      }
    },
  };

  return (
    <>
      <OverBlock desk={desk} block={field.key}>
        {lines ? (
          <textarea {...props} rows={1} />
        ) : (
          <input
            {...props}
            type="text"
            {...(typed
              ? {
                  role: 'combobox',
                  'aria-expanded': true,
                  'aria-controls': 'db-types',
                  'aria-activedescendant': taken < 0 ? undefined : `db-type-${String(taken)}`,
                }
              : {})}
          />
        )}
      </OverBlock>
      {typed && offered.choices.length > 0 && (
        <TypeList
          desk={desk}
          field={field}
          choices={offered.choices}
          taken={taken}
          choose={(choice) => {
            leave('enter', choice);
          }}
        />
      )}
    </>
  );
}

// The types proposed, under the field, at the size the interface has whatever the zoom
function TypeList({
  desk,
  field,
  choices,
  taken,
  choose,
}: {
  desk: DatabaseDesk;
  field: Field;
  choices: readonly TypeChoice[];
  taken: number;
  choose: (choice: TypeChoice) => void;
}): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  useFollowing(() => {
    const block = desk.block(field.key);
    const face = desk.face(field);
    const list = element.current;

    if (!block || !face || !list) {
      return;
    }

    const { box, right } = face;
    const { view, viewport } = desk;
    const corner = boardToScreen(view, viewport, {
      x: block.x + (right ? box.x + box.width + AROUND : box.x - AROUND),
      y: block.y + box.y,
    });
    const under = corner.y + box.height * view.scale + 2;
    const high = list.offsetHeight;
    const over = corner.y - high - 2;
    moveTo(
      list,
      {
        x: Math.max(EDGE_PX, right ? corner.x - list.offsetWidth : corner.x),
        y: under + high + DOCK_PX > viewport.height && over >= EDGE_PX ? over : under,
      },
      1,
    );
  });

  useLayoutEffect(() => {
    const at = element.current?.querySelector(`#db-type-${String(taken)}`);

    if (at instanceof HTMLElement && element.current) {
      const list = element.current;
      list.scrollTop = Math.min(
        at.offsetTop - 4,
        Math.max(list.scrollTop, at.offsetTop + at.offsetHeight + 4 - list.clientHeight),
      );
    }
  }, [taken]);

  return (
    <div ref={element} id="db-types" role="listbox" aria-label="Types" className="db-types">
      {choices.map((choice, at) => (
        <div
          key={`${choice.from} ${choice.word}`}
          id={`db-type-${String(at)}`}
          role="option"
          aria-selected={at === taken}
          className={`db-type${choice.from === 'page' ? ' own' : ''}${
            choice.from === 'page' && at > 0 && choices[at - 1]?.from !== 'page' ? ' apart' : ''
          }`}
          onPointerDown={(event) => {
            // The keyboard stays in the field, which this press leaves by its choice
            event.preventDefault();
            choose(choice);
          }}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          <PathIcon d={ICONS[kindIcon(choice.word, choice.own)]} size={14} />
          <span>{choice.word}</span>
          <span className="db-type-note">{choice.note}</span>
        </div>
      ))}
    </div>
  );
}

// The view a click would make, where it would be: its name, and what its rows are to say
function ComingView({
  desk,
  at,
  level,
}: {
  desk: DatabaseDesk;
  at: Point;
  level: Level;
}): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  const { width, height } = sizeOf(NEW_VIEW, level);
  useFollowing(() => {
    const corner = { x: at.x - width / 2, y: at.y - height / 2 };
    moveTo(element.current, boardToScreen(desk.view, desk.viewport, corner), desk.view.scale);
  });
  const line = (icon: IconName, text: string, own = ''): ReactElement => (
    <div className={`db-ghost-row${own}`}>
      <PathIcon d={ICONS[icon]} size={14} />
      {text}
    </div>
  );

  return (
    <div ref={element} className="db-over">
      <div className="db-ghost" data-testid="coming-view" style={{ width }}>
        {level === 'all' ? (
          <>
            {line('view', NEW_VIEW.name, ' name')}
            <div className="db-ghost-card">
              {line('table', 'Reads')}
              {line('filter', 'Only when')}
            </div>
          </>
        ) : (
          <div className="db-ghost-card alone">{line('view', NEW_VIEW.name, ' name')}</div>
        )}
      </div>
    </div>
  );
}

const NEW_VIEW = newView('view');

// A column on its way: the line where it lands, and its row with the pointer
function MovedColumn({
  desk,
  drag,
  state,
}: {
  desk: DatabaseDesk;
  drag: Extract<Drag, { kind: 'column' }>;
  state: DeskState;
}): ReactElement | null {
  const block = desk.block(drag.table);
  const column =
    block?.def.kind === 'table'
      ? block.def.columns.find(({ id }) => id === drag.column)
      : undefined;
  const from = rowOf(desk, state, drag.table, drag.column);

  return (
    (block && column && (
      <OverBlock desk={desk} block={drag.table}>
        {from && <div className="db-left-row" style={boxStyle(from)} />}
        <div className="db-landing" style={{ top: drag.landing.line - 1.5, width: block.width }} />
        <Row
          column={column}
          className="db-moved"
          box={{ x: 8, y: drag.y - ROW / 2, width: block.width, height: ROW }}
        />
      </OverBlock>
    )) ??
    null
  );
}

// A column drawn as a row that is not in its table
function Row({
  column,
  box,
  className,
}: {
  column: ColumnDef;
  box: Box;
  className: string;
}): ReactElement {
  return (
    <div className={`db-row ${className}`} style={boxStyle(box)}>
      <span className="db-row-name">{column.name}</span>
      <span className="db-row-type">{typeLabel(column)}</span>
    </div>
  );
}

// A block's card: where it starts under the name, nowhere for a name alone, and its middle
const cardOf = ({ height }: { height: number }): { top: number; middle: number } => {
  const top = height > BARE ? HEADER : 0;
  return { top, middle: (top + height) / 2 };
};

// A relation on its way: its line, the table it goes to, and the columns it would make
function ComingRelation({
  desk,
  drag,
  state,
}: {
  desk: DatabaseDesk;
  drag: Extract<Drag, { kind: 'relation' }>;
  state: DeskState;
}): ReactElement {
  const path = useRef<SVGPathElement>(null);
  const { from, side, at, joining } = drag;
  const over = drag.over === undefined || !joining ? undefined : desk.block(drag.over);
  const adds = joining?.adds ?? [];
  const adding = joining && adds.length > 0 ? desk.block(joining.from.table) : undefined;

  useFollowing(() => {
    const block = desk.block(from.table);

    if (!block) {
      return;
    }

    const row = from.column === undefined ? null : rowOf(desk, state, from.table, from.column);
    const { view, viewport } = desk;
    const start = boardToScreen(view, viewport, {
      x: side === 'left' ? block.x : block.x + block.width,
      y: block.y + (row ? row.y + row.height / 2 : cardOf(block).middle),
    });
    const end = boardToScreen(view, viewport, at);
    const middle = (start.x + end.x) / 2;
    path.current?.setAttribute(
      'd',
      `M${String(start.x)} ${String(start.y)}H${String(middle)}V${String(end.y)}H${String(end.x)}`,
    );
  });

  return (
    <>
      {over && (
        <OverBlock desk={desk} block={over.key}>
          <div
            className="db-target"
            style={boxStyle({
              x: 0,
              y: cardOf(over).top,
              width: over.width,
              height: over.height - cardOf(over).top,
            })}
          />
        </OverBlock>
      )}
      {adding && (
        <OverBlock desk={desk} block={adding.key}>
          {adds.map((column, i) => (
            <Row
              key={column.id}
              column={column}
              className={i === adds.length - 1 ? 'db-coming last' : 'db-coming'}
              box={{
                x: 0,
                y: adding.height - (cardOf(adding).top > 0 ? EDGE : 0) + i * ROW,
                width: adding.width,
                height: ROW + (i === adds.length - 1 ? EDGE : 0),
              }}
            />
          ))}
        </OverBlock>
      )}
      <svg className="db-line" aria-hidden="true">
        <path ref={path} />
      </svg>
    </>
  );
}
