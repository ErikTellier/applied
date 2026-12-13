// A function or a procedure in the side panel (docs/specs/database-routines.md, item 18): its
// kind, name, arguments (a row each: name, type, mode, default; Enter adds the next, Backspace on
// an empty name removes it), its return type (none for a procedure), language, volatility,
// Security definer, its body (a code field), note, the triggers calling it (each selecting its
// table and opening the trigger), and Delete. Each field saves once, as one edit of the routine
// through DatabaseEditing; a rename is followed by the triggers calling it.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import {
  LANGUAGES,
  MODES,
  type ArgMode,
  type RoutineArg,
  type RoutineDef,
  type Volatility,
} from '../../diagrams/database-routines.js';
import { CodeField } from './code-field.js';
import { Select, Swatches, Switch, TextField } from './fields.js';

/**
 * freeArgName
 *
 * Args:    routine: a definition
 * Returns: `arg_<n>`, the first n from 1 its arguments do not use
 */
export function freeArgName(routine: RoutineDef): string {
  const taken = new Set(routine.args.map((arg) => arg.name));

  for (let n = 1; ; n += 1) {
    if (!taken.has(`arg_${String(n)}`)) {
      return `arg_${String(n)}`;
    }
  }
}

/**
 * RoutineSection
 *
 * Args:    editing: the engine's; routineKey: the routine shown; focusName: a counter that
 *          changes when the ribbon asks for its name; focusBody: one that changes when the
 *          ribbon's Edit asks for its body
 * Returns: the routine's fields, or nothing while it is not one
 */
export function RoutineSection({
  editing,
  routineKey,
  focusName,
  focusBody,
}: {
  editing: DatabaseEditing;
  routineKey: string;
  focusName: number | undefined;
  focusBody?: number | undefined;
}): ReactElement | null {
  const routine = editing.routine?.(routineKey);
  const list = useRef<HTMLUListElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The argument whose name to focus once the routine is saved
  const [focus, setFocus] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (focus === undefined) {
      return;
    }

    const input = list.current?.querySelectorAll<HTMLInputElement>('.dbp-arg-name input')[focus];

    if (input) {
      input.focus();
      input.select();
      setFocus(undefined);
    }
  }, [focus]);

  useEffect(() => {
    if (focusBody !== undefined && focusBody > 0) {
      body.current?.querySelector('textarea')?.focus();
    }
  }, [focusBody]);

  if (routine === undefined) {
    return null;
  }

  const save = (patch: Partial<RoutineDef>): void => {
    editing.setRoutine?.(routineKey, { ...routine, ...patch });
  };
  const saveArgs = (args: RoutineArg[]): void => {
    save({ args });
  };
  const insert = (at: number): void => {
    const args = [...routine.args];
    args.splice(at, 0, { name: freeArgName(routine), type: 'integer', mode: 'in', default: null });
    saveArgs(args);
    setFocus(at);
  };
  const setArg = (index: number, patch: Partial<RoutineArg>): void => {
    saveArgs(routine.args.map((arg, at) => (at === index ? { ...arg, ...patch } : arg)));
  };
  // The triggers calling it, as `table.trigger`
  const usedBy = editing
    .tables()
    .flatMap(({ key, name }) =>
      (editing.table(key)?.triggers ?? [])
        .filter((trigger) => trigger.function === routine.name)
        .map((trigger) => ({ key, id: trigger.id, label: `${name}.${trigger.name}` })),
    );
  const isFunction = routine.kind === 'function';

  return (
    <div className="dbp-section">
      <div className="dbp-switches" role="group" aria-label="Kind">
        <Switch
          label="Function"
          on={isFunction}
          onToggle={() => {
            save({ kind: 'function', returns: routine.returns ?? 'void' });
          }}
        />
        <Switch
          label="Procedure"
          on={!isFunction}
          onToggle={() => {
            save({ kind: 'procedure', returns: null });
          }}
        />
      </div>
      <TextField
        key={`name-${routineKey}`}
        label="Name"
        value={routine.name}
        select={focusName}
        validate={(text) => (text.trim() === '' ? 'A name is needed' : undefined)}
        onCommit={(text) => {
          save({ name: text.trim() });
        }}
      />
      <Swatches
        value={editing.colorOf(routineKey)}
        onPick={(color) => {
          editing.setColor(routineKey, color);
        }}
      />
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Arguments · {routine.args.length}</h3>
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            insert(routine.args.length);
          }}
        >
          + Add argument
        </button>
      </div>
      <ul className="dbp-values" aria-label="Arguments" ref={list}>
        {routine.args.map((arg, index) => (
          <li key={`${String(index)}-${arg.name}`} className="dbp-value dbp-arg">
            <TextField
              className="dbp-arg-name"
              label={`Argument ${String(index + 1)}`}
              value={arg.name}
              validate={(text) =>
                text.trim() !== '' &&
                routine.args.some((other, at) => at !== index && other.name === text.trim())
                  ? `${text.trim()} is an argument already`
                  : undefined
              }
              onCommit={(text) => {
                setArg(index, { name: text.trim() });
              }}
              onEnter={() => {
                insert(index + 1);
              }}
              onKeyDown={(event) => {
                // Backspace in an empty name removes the argument
                if (event.key === 'Backspace' && event.currentTarget.value === '') {
                  event.preventDefault();
                  saveArgs(routine.args.filter((_, at) => at !== index));
                  setFocus(Math.max(0, index - 1));
                }
              }}
            />
            <TextField
              className="dbp-arg-type"
              label={`Type of ${arg.name}`}
              value={arg.type}
              onCommit={(text) => {
                setArg(index, { type: text.trim() });
              }}
            />
            <Select
              label={`Mode of ${arg.name}`}
              value={arg.mode}
              options={MODES.map((mode) => ({ value: mode, text: mode.toUpperCase() }))}
              onPick={(mode) => {
                setArg(index, { mode: mode as ArgMode });
              }}
            />
            <TextField
              className="dbp-arg-default"
              label={`Default of ${arg.name}`}
              value={arg.default ?? ''}
              placeholder="Default"
              onCommit={(text) => {
                setArg(index, { default: text.trim() === '' ? null : text.trim() });
              }}
            />
          </li>
        ))}
      </ul>
      {isFunction && (
        <TextField
          key={`returns-${routineKey}`}
          label="Returns"
          value={routine.returns ?? ''}
          placeholder="void"
          onCommit={(text) => {
            save({ returns: text.trim() === '' ? 'void' : text.trim() });
          }}
        />
      )}
      <div className="dbp-row">
        <Select
          label="Language"
          value={routine.language}
          options={[
            ...(LANGUAGES.includes(routine.language) ? [] : [routine.language]),
            ...LANGUAGES,
          ].map((language) => ({ value: language, text: language }))}
          onPick={(language) => {
            save({ language });
          }}
        />
        <Select
          label="Volatility"
          value={routine.volatility ?? ''}
          options={[
            { value: '', text: 'Default' },
            { value: 'volatile', text: 'Volatile' },
            { value: 'stable', text: 'Stable' },
            { value: 'immutable', text: 'Immutable' },
          ]}
          onPick={(volatility) => {
            save({ volatility: volatility === '' ? null : (volatility as Volatility) });
          }}
        />
      </div>
      <div className="dbp-switches">
        <Switch
          label="Security definer"
          on={routine.definer}
          onToggle={() => {
            save({ definer: !routine.definer });
          }}
        />
      </div>
      <div ref={body}>
        <CodeField
          key={`body-${routineKey}`}
          label="Body"
          value={routine.body}
          rows={6}
          placeholder="begin … end;"
          onCommit={(text) => {
            save({ body: text });
          }}
        />
      </div>
      <TextField
        key={`note-${routineKey}`}
        label="Note"
        value={routine.note ?? ''}
        onCommit={(text) => {
          save({ note: text.trim() === '' ? null : text.trim() });
        }}
      />
      <div className="dbp-field">
        <h3 className="dbp-heading">Used by</h3>
        {usedBy.length === 0 ? (
          <p className="dbp-muted">No trigger calls it yet.</p>
        ) : (
          <ul className="dbp-links">
            {usedBy.map((trigger) => (
              <li key={`${trigger.key}-${String(trigger.id)}`}>
                <button
                  type="button"
                  className="dbp-link"
                  onClick={() => {
                    editing.selectColumns(trigger.key, []);
                    editing.openPart?.(trigger.key, 'triggers', trigger.id);
                  }}
                >
                  {trigger.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          editing.deleteSelection();
        }}
      >
        Delete {isFunction ? 'function' : 'procedure'}
      </button>
    </div>
  );
}
