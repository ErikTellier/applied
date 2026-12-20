// The inspector's "Colours" section (docs/specs/variables-and-prefabs.md, items 15 to 21). With
// nothing selected it shows the page's colours: its variables, with their names, then the other
// colours used on the page, the most used first, each with its count (read from the server, again
// at each change of the objects). With a selection it shows the colours of the selection and of all
// it holds, at any depth. A colour pressed opens its picker: dragged, everything that uses it
// follows at once; let go, the change is kept, one step of the history. Its popover also shows what
// uses it, makes it a variable, or puts a variable in its place. In Simplified the section shows
// the swatches alone; in Advanced, their names and counts.
import { hexOf } from '@applied/contracts/brick';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import type { UsedColour, Variable } from '../../api/variables.js';
import { keyName, type PaintKey } from '../../board/colour-usage.js';
import { boardPaints, COLOR_ROW, FILL_ROW } from '../../board/palette-glsl.js';
import {
  boardVariables,
  freeVariableName,
  groupOf,
  type ColourTarget,
  type VariableActions,
} from '../../board/variables.js';
import { ColourPicker, cssOf } from '../colour-picker.js';
import { usePageDesign } from '../page-design.js';
import { useSimplified } from '../shell/mode.js';
import { IconButton, PlusIcon, Popover, Section } from './controls.js';

// How long the page's colours wait after a change before they are read again, in ms
const READ_AFTER_MS = 250;

/** What a colour added to the page starts as. */
const NEW_COLOUR = 0x2563ebff;

/**
 * ColourRow
 *
 * Usage:  a line of the section: the colour, the variable it is if any, its value as drawn, and
 *         how many objects use it (undefined for a page's variable read before its count).
 */
export interface ColourRow {
  colour: PaintKey;
  variable: Variable | undefined;
  rgba: number;
  count: number | undefined;
}

// The palette's row a colour is read from
const rowOf = (colour: PaintKey): number => (colour.row === 'color' ? COLOR_ROW : FILL_ROW);

/**
 * colourRows
 *
 * Args:    used: the colours used and their counts; variables: the project's; page: the page
 *          shown, whose own variables are listed even unused (undefined for a selection);
 *          rgbaOf: a colour's value as drawn
 * Returns: the variables' rows, in their order, then the other colours, the most used first
 */
export function colourRows(
  used: readonly { colour: PaintKey; count: number }[],
  variables: readonly Variable[],
  page: number | undefined,
  rgbaOf: (colour: PaintKey) => number,
): { variables: ColourRow[]; others: ColourRow[] } {
  const ofPaint = new Map<number, Variable>();

  for (const variable of variables) {
    if (variable.colour !== undefined) {
      ofPaint.set(variable.colour, variable);
    }
  }

  const named: ColourRow[] = [];
  const others: ColourRow[] = [];
  const seen = new Set<number>();

  for (const { colour, count } of used) {
    const variable = colour.row === 'own' ? ofPaint.get(colour.paint) : undefined;
    const row = { colour, variable, rgba: rgbaOf(colour), count };

    if (variable) {
      seen.add(variable.id);
      named.push(row);
    } else {
      others.push(row);
    }
  }

  // The page's own colours, even those nothing uses yet
  if (page !== undefined) {
    for (const variable of variables) {
      if (variable.page === page && variable.colour !== undefined && !seen.has(variable.id)) {
        named.push({
          colour: { paint: variable.colour, row: 'own' },
          variable,
          rgba: rgbaOf({ paint: variable.colour, row: 'own' }),
          count: 0,
        });
      }
    }
  }

  const order = (row: ColourRow): number => row.variable?.ord ?? 0;
  named.sort((a, b) => order(a) - order(b) || (a.variable?.id ?? 0) - (b.variable?.id ?? 0));
  others.sort((a, b) => (b.count ?? 0) - (a.count ?? 0));

  return { variables: named, others };
}

// The project's variables, read again when they change
function useVariables(): readonly Variable[] {
  return useSyncExternalStore(
    (listener) => boardVariables.subscribe(listener),
    () => boardVariables.all(),
  );
}

// The palette's revision, so that a colour changed elsewhere is drawn again
function usePaletteRevision(): number {
  return useSyncExternalStore(
    (listener) => boardPaints.subscribe(listener),
    () => boardPaints.revision,
  );
}

// The page's colours and their counts, read again a moment after each change of the objects
function usePageColours(
  actions: VariableActions | undefined,
  watch: ((listener: () => void) => () => void) | undefined,
  page: number | undefined,
  variables: readonly Variable[],
): readonly UsedColour[] {
  const [colours, setColours] = useState<readonly UsedColour[]>([]);

  useEffect(() => {
    if (!actions || page === undefined) {
      return undefined;
    }

    let live = true;
    let timer: number | undefined;
    const read = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void actions.pageColours().then(
          (next) => {
            if (live) {
              setColours(next);
            }
          },
          () => undefined,
        );
      }, READ_AFTER_MS);
    };

    read();
    const stop = watch?.(read);

    return () => {
      live = false;
      window.clearTimeout(timer);
      stop?.();
    };
    // The variables changed may change the counts' rows: read again then too
  }, [actions, watch, page, variables]);

  return colours;
}

/**
 * ColoursSection
 *
 * Args:    selection: whether it shows the selection's colours (else the page's)
 * Returns: the section, nothing without a board (a panel drawn alone)
 */
export function ColoursSection({
  selection = false,
}: {
  selection?: boolean;
}): ReactElement | null {
  const design = usePageDesign();
  const simplified = useSimplified();
  const variables = useVariables();
  const revision = usePaletteRevision();
  const actions = design.variables;
  const used = usePageColours(
    selection ? undefined : actions,
    design.watch,
    design.page,
    variables,
  );
  const [opened, setOpened] = useState<{ name: string; anchor: HTMLElement } | undefined>();
  const add = useRef<HTMLSpanElement>(null);
  const [adding, setAdding] = useState(false);

  // The selection's colours are read at each drawing: the inspector draws again at each change
  const selected = selection && actions ? actions.selectionColours() : [];
  const selectedKey = selected.map((use) => `${keyName(use)}:${String(use.keys.length)}`).join();
  const rows = useMemo(
    () =>
      colourRows(
        selection
          ? selected.map((use) => ({ colour: use, count: use.keys.length }))
          : used.map((use) => ({ colour: use, count: use.count })),
        variables,
        selection ? undefined : design.page,
        (colour) => boardPaints.rgba(rowOf(colour), colour.paint),
      ),
    // The palette's revision gives the values as drawn
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, selectedKey, used, variables, design.page, revision],
  );

  if (!actions) {
    return null;
  }

  const all = [...rows.variables, ...rows.others];
  const chosen = opened && all.find((row) => keyName(row.colour) === opened.name);
  const kind = selection ? 'selection' : 'page';
  const targetOf = (row: ColourRow): ColourTarget =>
    row.variable
      ? { kind: 'variable', variable: row.variable }
      : {
          kind,
          colour: row.colour,
          rgba: boardPaints.lightRgba(rowOf(row.colour), row.colour.paint),
        };

  const swatches = (list: ColourRow[], label: string): ReactElement | null =>
    list.length === 0 ? null : (
      <div
        role="group"
        aria-label={label}
        className={simplified ? 'insp-swatches' : 'insp-colour-rows'}
      >
        {list.map((row) => {
          const name = row.variable ? row.variable.name : hexOf(row.rgba).slice(1);
          const count = row.count ?? 0;
          const words = `${name}, used ${String(count)} ${count === 1 ? 'time' : 'times'}`;
          const press = (anchor: HTMLElement): void => {
            const key = keyName(row.colour);
            setOpened(opened?.name === key ? undefined : { name: key, anchor });
          };

          return simplified ? (
            <button
              key={keyName(row.colour)}
              type="button"
              aria-label={words}
              aria-haspopup="true"
              aria-expanded={opened?.name === keyName(row.colour)}
              title={words}
              data-paint={row.variable?.colour}
              style={{ background: cssOf(row.rgba) }}
              onClick={(event) => {
                press(event.currentTarget);
              }}
            />
          ) : (
            <button
              key={keyName(row.colour)}
              type="button"
              className="insp-colour-row"
              aria-label={words}
              aria-haspopup="true"
              aria-expanded={opened?.name === keyName(row.colour)}
              onClick={(event) => {
                press(event.currentTarget);
              }}
            >
              <span
                className="insp-colour-chip"
                data-paint={row.variable?.colour}
                style={{ background: cssOf(row.rgba) }}
              />
              <span className="insp-colour-name">
                {row.variable ? groupOf(row.variable.name).own : name}
              </span>
              <span className="insp-colour-count">{count}</span>
            </button>
          );
        })}
      </div>
    );

  return (
    <Section
      title="Colours"
      actions={
        selection ? undefined : (
          <span ref={add}>
            <IconButton
              label="Add a colour"
              icon={<PlusIcon />}
              press={() => {
                if (adding) {
                  return;
                }

                setAdding(true);
                const page = design.page;
                const group = design.title === '' ? 'Page' : design.title;
                const name = freeVariableName(`${group}/Colour`, variables);
                void actions
                  .save([
                    {
                      name,
                      kind: 'colour',
                      value: hexOf(NEW_COLOUR),
                      ...(page === undefined ? {} : { page }),
                    },
                  ])
                  .finally(() => {
                    setAdding(false);
                    const made = boardVariables.all().find((variable) => variable.name === name);

                    if (made?.colour !== undefined && add.current) {
                      setOpened({
                        name: keyName({ paint: made.colour, row: 'own' }),
                        anchor: add.current,
                      });
                    }
                  });
              }}
            />
          </span>
        )
      }
    >
      {swatches(rows.variables, selection ? 'Variables of the selection' : 'Page variables')}
      {swatches(rows.others, selection ? 'Other colours of the selection' : 'Other colours')}
      {all.length === 0 && (
        <p className="shell-insp-muted">
          {selection ? 'No colour of its own.' : 'Nothing is drawn on this page yet.'}
        </p>
      )}
      {!selection && !simplified && design.openVariables && (
        <button
          type="button"
          className="insp-link"
          data-variables-opener=""
          onClick={design.openVariables}
        >
          All variables…
        </button>
      )}
      {opened && chosen && (
        <ColourPopover
          key={opened.name}
          anchor={opened.anchor}
          row={chosen}
          target={targetOf(chosen)}
          actions={actions}
          variables={variables}
          onClose={() => {
            setOpened(undefined);
          }}
        />
      )}
    </Section>
  );
}

// A colour's popover: its name (a variable's, renamed here), its picker, and what its row does
function ColourPopover({
  anchor,
  row,
  target,
  actions,
  variables,
  onClose,
}: {
  anchor: HTMLElement;
  row: ColourRow;
  target: ColourTarget;
  actions: VariableActions;
  variables: readonly Variable[];
  onClose: () => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [replacing, setReplacing] = useState(false);
  // The variables page a colour made a variable goes to: the last used, or another chosen
  // (docs/specs/variables-pages.md, item 16)
  const design = usePageDesign();
  const homes = design.variablesPages ?? [];
  const [home, setHome] = useState<number | undefined>(
    homes.find((page) => page.id === design.lastVariables)?.id ?? homes[0]?.id,
  );
  const variable = row.variable;
  const colourVariables = variables.filter(
    (candidate) => candidate.colour !== undefined && candidate.id !== variable?.id,
  );
  const title = variable ? variable.name : hexOf(row.rgba).slice(1);
  // Its own name renamed, its group kept (the Variables panel moves it to another)
  const parts = variable ? groupOf(variable.name) : { group: '', own: '' };
  const rename = (): void => {
    const own = (typed ?? '').trim().replaceAll('/', ' ');
    setTyped(undefined);
    const name = parts.group === '' ? own : `${parts.group}/${own}`;

    if (variable && own !== '' && name !== variable.name) {
      void actions.save([{ id: variable.id, name }]);
    }
  };

  return (
    <Popover anchor={anchor} label={`Colour ${title}`} onClose={onClose}>
      {variable && (
        <div className="insp-row insp-entry-head">
          <span className="insp-field">
            <input
              type="text"
              aria-label="Variable name"
              spellCheck={false}
              value={typed ?? parts.own}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();

                if (event.key === 'Enter') {
                  rename();
                } else if (event.key === 'Escape') {
                  setTyped(undefined);
                }
              }}
              onBlur={rename}
            />
          </span>
        </div>
      )}
      <ColourPicker
        name={title}
        start={row.rgba}
        onLive={(rgba) => {
          actions.live(target, rgba);
        }}
        onApply={(rgba) => {
          actions.apply(target, rgba);
        }}
        // A variable's own colour takes a value, any other takes the variable's place
        onVariable={
          target.kind === 'variable'
            ? undefined
            : (taken) => {
                actions.replaceWith(target, taken);
                onClose();
              }
        }
      />
      <div className="insp-colour-actions">
        <button
          type="button"
          className="insp-field insp-button-field"
          onClick={() => {
            actions.selectUsing(target);
            onClose();
          }}
        >
          Select what uses it
        </button>
        {target.kind !== 'variable' && (
          <>
            <button
              type="button"
              className="insp-field insp-button-field"
              onClick={() => {
                actions.makeVariable(target, 'Colour', home);
                onClose();
              }}
            >
              Make it a variable
            </button>
            {homes.length > 0 ? (
              <label className="insp-variable-home">
                <span>In</span>
                <select
                  className="insp-field"
                  aria-label="Variables page"
                  value={home}
                  onChange={(event) => {
                    setHome(Number(event.target.value));
                  }}
                >
                  {homes.map((page) => (
                    <option key={page.id} value={page.id}>
                      {page.title === '' ? 'Untitled page' : page.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="insp-variable-home shell-insp-muted">In a new page, “Variables”</p>
            )}
            <button
              type="button"
              className="insp-field insp-button-field"
              aria-expanded={replacing}
              disabled={colourVariables.length === 0}
              onClick={() => {
                setReplacing(!replacing);
              }}
            >
              Put a variable in its place
            </button>
            {replacing && (
              <div
                role="group"
                aria-label="Variables to put in its place"
                className="insp-swatches"
              >
                {colourVariables.map((candidate) => (
                  <button
                    key={candidate.id}
                    type="button"
                    aria-label={candidate.name}
                    title={candidate.name}
                    style={{ background: cssOf(candidate.rgba ?? 0) }}
                    onClick={() => {
                      actions.replaceWith(target, candidate);
                      onClose();
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Popover>
  );
}
