// The Variables panel (docs/specs/variables-and-prefabs.md, items 9, 10 and 14): the project's
// variables by group ("Brand/Main" is Main in Brand), each with its value and how many objects use
// it; a press on the count selects them on the page shown. A variable is added (a colour, a number
// or a text style), renamed (its whole name, which moves it to another group), given another value,
// a colour a dark value, or deleted (what used it keeps its last value). Each change is one step of
// the history. It is opened from the project's menu and from the page's Colours section; Escape or
// a press outside closes it.
import { hexOf } from '@applied/contracts/brick';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { UsedColour, Variable, VariableKind, VariableStyle } from '../api/variables.js';
import {
  boardVariables,
  freeVariableName,
  groupOf,
  type VariableActions,
} from '../board/variables.js';
import { ColourPicker, cssOf } from './colour-picker.js';

// What a variable added starts as, by kind
const STARTS: Readonly<Record<Exclude<VariableKind, 'test'>, string | number | VariableStyle>> = {
  colour: hexOf(0x2563ebff),
  number: 8,
  textStyle: { font: 0, size: 16, lineHeight: 0 },
};

const KIND_WORDS: Readonly<Record<VariableKind, string>> = {
  colour: 'Colour',
  number: 'Number',
  textStyle: 'Text style',
  test: 'Test',
};

/**
 * groupsOf
 *
 * Args:    variables: the project's
 * Returns: them by group, the groups in the order of their first variable, "" for none
 */
export function groupsOf(variables: readonly Variable[]): [string, Variable[]][] {
  const groups = new Map<string, Variable[]>();

  for (const variable of variables) {
    const { group } = groupOf(variable.name);
    const list = groups.get(group) ?? [];
    list.push(variable);
    groups.set(group, list);
  }

  return [...groups];
}

/**
 * VariablesPanel
 *
 * Args:    actions: what is done with the variables; watch: told of each change of the objects
 *          (to count again); onClose: the panel closed
 * Returns: the panel
 */
export function VariablesPanel({
  actions,
  watch,
  onClose,
}: {
  actions: VariableActions;
  watch: (listener: () => void) => () => void;
  onClose: () => void;
}): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const variables = useSyncExternalStore(
    (listener) => boardVariables.subscribe(listener),
    () => boardVariables.all(),
  );
  const [counts, setCounts] = useState<ReadonlyMap<number, number>>(new Map());
  const [open, setOpen] = useState<number | undefined>(undefined);

  // Counted now and after each change: links for numbers and styles, the page's uses for colours
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const read = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void Promise.all([actions.linkCounts(), actions.pageColours()]).then(
          ([links, used]) => {
            if (live) {
              setCounts(countsOf(links, used, boardVariables.all()));
            }
          },
          () => undefined,
        );
      }, 250);
    };

    read();
    const stop = watch(read);

    return () => {
      live = false;
      window.clearTimeout(timer);
      stop();
    };
  }, [actions, watch, variables]);

  // Escape or a press outside closes it
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Element | null;

      if (
        target &&
        !root.current?.contains(target) &&
        !target.closest('[data-variables-opener], [role="menu"], .insp-popover')
      ) {
        onClose();
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);

  const addOf = (kind: Exclude<VariableKind, 'test'>) => (): void => {
    const name = freeVariableName(KIND_WORDS[kind], variables);
    void actions.save([{ name, kind, value: STARTS[kind] }]).then(() => {
      const made = boardVariables.all().find((variable) => variable.name === name);
      setOpen(made?.id);
    });
  };

  return (
    <div ref={root} className="agents-panel variables-panel" role="dialog" aria-label="Variables">
      <div className="agents-panel-head">
        <h2>Variables</h2>
      </div>
      <div className="variables-panel-add" role="group" aria-label="Add a variable">
        {(['colour', 'number', 'textStyle'] as const).map((kind) => (
          <button key={kind} type="button" className="agents-panel-button" onClick={addOf(kind)}>
            + {KIND_WORDS[kind]}
          </button>
        ))}
      </div>
      {variables.length === 0 && (
        <p className="agents-panel-empty">
          No variable yet. A colour, a number or a text style kept here is used by every object
          linked to it.
        </p>
      )}
      {groupsOf(variables).map(([group, list]) => (
        <section key={group} className="variables-panel-group" aria-label={group || 'No group'}>
          {group !== '' && <h3>{group}</h3>}
          <ul>
            {list.map((variable) => (
              <VariableLine
                key={variable.id}
                variable={variable}
                count={counts.get(variable.id) ?? 0}
                open={open === variable.id}
                actions={actions}
                onOpen={() => {
                  setOpen(open === variable.id ? undefined : variable.id);
                }}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// The counts by variable: a number's or a style's links, a colour's uses on the page shown
function countsOf(
  links: ReadonlyMap<number, number>,
  used: readonly UsedColour[],
  variables: readonly Variable[],
): Map<number, number> {
  const counts = new Map(links);

  for (const variable of variables) {
    if (variable.colour !== undefined) {
      const uses = used.filter((use) => use.row === 'own' && use.paint === variable.colour);
      counts.set(
        variable.id,
        uses.reduce((sum, use) => sum + use.count, 0),
      );
    }
  }

  return counts;
}

// A variable's line: its value, its own name and its count; opened, what changes it
function VariableLine({
  variable,
  count,
  open,
  actions,
  onOpen,
}: {
  variable: Variable;
  count: number;
  open: boolean;
  actions: VariableActions;
  onOpen: () => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const { own } = groupOf(variable.name);
  const rename = (): void => {
    const name = (typed ?? '').trim();
    setTyped(undefined);

    if (name !== '' && name !== variable.name) {
      void actions.save([{ id: variable.id, name }]);
    }
  };

  return (
    <li className="variables-panel-line">
      <div className="variables-panel-row">
        <button
          type="button"
          className="variables-panel-value"
          aria-label={`${variable.name}, ${valueWords(variable)}`}
          aria-expanded={open}
          onClick={onOpen}
        >
          {variable.kind === 'colour' ? (
            <span className="insp-colour-chip" style={{ background: cssOf(variable.rgba ?? 0) }} />
          ) : (
            <span className="variables-panel-kind" aria-hidden="true">
              {variable.kind === 'number' ? '#' : 'Aa'}
            </span>
          )}
          <span className="variables-panel-name">{own}</span>
          <span className="variables-panel-note">{valueWords(variable)}</span>
        </button>
        <button
          type="button"
          className="variables-panel-count"
          aria-label={`Select what uses ${variable.name} (${String(count)})`}
          title="Select what uses it on this page"
          onClick={() => {
            actions.selectUsing({ kind: 'variable', variable });
          }}
        >
          {count}
        </button>
      </div>
      {open && (
        <div className="variables-panel-edit">
          <label className="variables-panel-field">
            <span>Name</span>
            <input
              type="text"
              aria-label="Variable name"
              spellCheck={false}
              value={typed ?? variable.name}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();

                if (event.key === 'Enter') {
                  rename();
                }
              }}
              onBlur={rename}
            />
          </label>
          <ValueEditor variable={variable} actions={actions} />
          <button
            type="button"
            className="agents-panel-button"
            onClick={() => {
              void actions.save([], [variable]);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

// A variable's value as the panel says it
function valueWords(variable: Variable): string {
  if (variable.kind === 'colour') {
    const light = hexOf(variable.rgba ?? 0).slice(1);
    return variable.dark === undefined ? light : `${light} · dark ${hexOf(variable.dark).slice(1)}`;
  }

  if (variable.kind === 'number') {
    return String(variable.number ?? 0);
  }

  const style = variable.style;
  return style ? `${String(style.size)} px` : '';
}

// What changes a variable's value: a colour's picker (and its dark value), a number, a style's size
function ValueEditor({
  variable,
  actions,
}: {
  variable: Variable;
  actions: VariableActions;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);

  if (variable.kind === 'colour') {
    return (
      <>
        <ColourPicker
          name={variable.name}
          start={variable.rgba ?? 0}
          onLive={(rgba) => {
            actions.live({ kind: 'variable', variable }, rgba);
          }}
          onApply={(rgba) => {
            actions.apply({ kind: 'variable', variable }, rgba);
          }}
        />
        <div className="variables-panel-dark">
          <span>Dark value</span>
          {variable.dark === undefined ? (
            <button
              type="button"
              className="agents-panel-button"
              onClick={() => {
                void actions.save([{ id: variable.id, dark: hexOf(variable.rgba ?? 0) }]);
              }}
            >
              Add
            </button>
          ) : (
            <button
              type="button"
              className="agents-panel-button"
              onClick={() => {
                void actions.save([{ id: variable.id, dark: null }]);
              }}
            >
              Remove
            </button>
          )}
        </div>
        {variable.dark !== undefined && (
          <ColourPicker
            name={`${variable.name} dark`}
            start={variable.dark}
            onApply={(dark) => {
              void actions.save([{ id: variable.id, dark: hexOf(dark) }]);
            }}
          />
        )}
      </>
    );
  }

  const held = variable.kind === 'number' ? (variable.number ?? 0) : (variable.style?.size ?? 16);
  const keep = (): void => {
    const value = Number(typed);
    setTyped(undefined);

    if (typed === undefined || !Number.isFinite(value) || value === held) {
      return;
    }

    void actions.save([
      {
        id: variable.id,
        value:
          variable.kind === 'number'
            ? value
            : { ...(variable.style ?? { font: 0, size: 16, lineHeight: 0 }), size: value },
      },
    ]);
  };

  return (
    <label className="variables-panel-field">
      <span>{variable.kind === 'number' ? 'Value' : 'Size'}</span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={variable.kind === 'number' ? 'Variable value' : 'Variable size'}
        value={typed ?? String(held)}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();

          if (event.key === 'Enter') {
            keep();
          }
        }}
        onBlur={keep}
      />
    </label>
  );
}
