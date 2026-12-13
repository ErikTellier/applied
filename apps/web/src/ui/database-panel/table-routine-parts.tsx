// A table's parts in the side panel, after its columns (docs/specs/database-routines.md, item
// 16): its triggers, its partitioning and its row security with its policies, each a section
// shown when the table has it, its items folded as the columns are (a click opens one in place).
// A table without them shows one line of links that add the section with its first item open. A
// footer's badge clicked on the board opens its section (DatabaseEditing's partFocus). Every
// field saves once, as one edit of the table through DatabaseEditing.
import { useState, type ReactElement } from 'react';
import type { DatabaseEditing, TableDef } from '../../diagrams/database-model.js';
import {
  addPolicy,
  addTrigger,
  COMMANDS,
  EVENTS,
  hashParts,
  METHODS,
  newPartition,
  newRoutineDef,
  nextPart,
  removePolicy,
  removeTrigger,
  setPartition,
  setRowSecurity,
  TIMINGS,
  updatePolicy,
  updateTrigger,
  type PartitionDef,
  type PartitionMethod,
  type PartitionPart,
  type PolicyCommand,
  type PolicyDef,
  type TriggerDef,
  type TriggerEvent,
  type TriggerLevel,
  type TriggerTiming,
} from '../../diagrams/database-routines.js';
import { CodeField } from './code-field.js';
import { Select, Switch, TextField } from './fields.js';

/** The item open: a trigger's or a policy's id, or a partition's place. */
type Open = { part: 'triggers' | 'policies'; id: number } | undefined;

// The value the "New trigger function…" choice has in the function list
const NEW_FUNCTION = '\u0000new';

/**
 * triggerSummary
 *
 * Args:    trigger: a definition
 * Returns: its row's summary, as `BEFORE UPDATE · row → set_updated_at`
 */
export function triggerSummary(trigger: TriggerDef): string {
  const events = trigger.events.map((event) => event.toUpperCase()).join(' OR ');
  const target = trigger.function === '' ? '…' : trigger.function;
  return `${trigger.timing.toUpperCase()} ${events} · ${trigger.level} → ${target}`;
}

/**
 * TableRoutineParts
 *
 * Args:    editing: the engine's; tableKey: the table shown; table: its definition
 * Returns: its parts' sections, or the links that add them
 */
export function TableRoutineParts({
  editing,
  tableKey,
  table,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
}): ReactElement {
  const [open, setOpen] = useState<Open>(undefined);
  const [seen, setSeen] = useState(0);
  const asked = editing.partFocus?.();

  // A footer's badge or a "Used by" link asked for a part: its item opened
  if (asked !== undefined && asked.n !== seen && asked.table === tableKey) {
    setSeen(asked.n);

    if (asked.part === 'triggers') {
      const id = asked.id || (table.triggers?.[0]?.id ?? 0);
      setOpen(id > 0 ? { part: 'triggers', id } : undefined);
    } else if (asked.part === 'security') {
      const id = asked.id || (table.policies?.[0]?.id ?? 0);
      setOpen(id > 0 ? { part: 'policies', id } : undefined);
    }
  }

  const save = (next: TableDef): void => {
    editing.setTable(tableKey, next);
  };
  const triggers = table.triggers ?? [];
  const policies = table.policies ?? [];
  const hasSecurity = table.rls !== undefined || policies.length > 0;
  const addTriggerOpen = (): void => {
    const made = addTrigger(table);
    save(made.table);
    setOpen({ part: 'triggers', id: made.id });
  };
  const addPolicyOpen = (base: TableDef): void => {
    const made = addPolicy(base);
    save(made.table);
    setOpen({ part: 'policies', id: made.id });
  };

  return (
    <>
      {(triggers.length === 0 || table.partition === undefined || !hasSecurity) && (
        <p className="dbp-part-links">
          {triggers.length === 0 && (
            <button type="button" className="dbp-link" onClick={addTriggerOpen}>
              + Trigger
            </button>
          )}
          {table.partition === undefined && (
            <button
              type="button"
              className="dbp-link"
              onClick={() => {
                save(setPartition(table, newPartition(table, 'range')));
              }}
            >
              + Partitioning
            </button>
          )}
          {!hasSecurity && (
            <button
              type="button"
              className="dbp-link"
              onClick={() => {
                addPolicyOpen(setRowSecurity(table, 'enabled'));
              }}
            >
              + Row security
            </button>
          )}
        </p>
      )}
      {triggers.length > 0 && (
        <div className="dbp-part" aria-label="Triggers">
          <div className="dbp-columns-head">
            <h3 className="dbp-heading">Triggers · {triggers.length}</h3>
            <button type="button" className="dbp-link" onClick={addTriggerOpen}>
              + Add trigger
            </button>
          </div>
          <ul className="dbp-columns">
            {triggers.map((trigger) => {
              const isOpen = open?.part === 'triggers' && open.id === trigger.id;
              return (
                <li key={trigger.id} className={isOpen ? 'dbp-column-open' : undefined}>
                  <button
                    type="button"
                    className="dbp-column-button dbp-part-row"
                    aria-expanded={isOpen}
                    onClick={() => {
                      setOpen(isOpen ? undefined : { part: 'triggers', id: trigger.id });
                    }}
                  >
                    <span className="dbp-column-name">{trigger.name}</span>
                    <span className="dbp-column-type">{triggerSummary(trigger)}</span>
                    <span className="dbp-chevron" aria-hidden="true">
                      {isOpen ? '▾' : '›'}
                    </span>
                  </button>
                  {isOpen && (
                    <TriggerFields
                      editing={editing}
                      tableKey={tableKey}
                      table={table}
                      trigger={trigger}
                      save={save}
                      onRemoved={() => {
                        setOpen(undefined);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {table.partition !== undefined && (
        <PartitionFields table={table} partition={table.partition} save={save} />
      )}
      {hasSecurity && (
        <div className="dbp-part" aria-label="Row security">
          <h3 className="dbp-heading">Row security</h3>
          <div className="dbp-switches" role="group" aria-label="Row security">
            {(['off', 'enabled', 'forced'] as const).map((mode) => (
              <Switch
                key={mode}
                label={mode === 'off' ? 'Off' : mode === 'enabled' ? 'Enabled' : 'Forced'}
                on={(table.rls ?? 'off') === mode}
                onToggle={() => {
                  save(setRowSecurity(table, mode === 'off' ? null : mode));
                }}
              />
            ))}
          </div>
          <div className="dbp-columns-head">
            <h3 className="dbp-heading">Policies · {policies.length}</h3>
            <button
              type="button"
              className="dbp-link"
              onClick={() => {
                addPolicyOpen(table);
              }}
            >
              + Add policy
            </button>
          </div>
          <ul className="dbp-columns">
            {policies.map((policy) => {
              const isOpen = open?.part === 'policies' && open.id === policy.id;
              return (
                <li key={policy.id} className={isOpen ? 'dbp-column-open' : undefined}>
                  <button
                    type="button"
                    className="dbp-column-button dbp-part-row"
                    aria-expanded={isOpen}
                    onClick={() => {
                      setOpen(isOpen ? undefined : { part: 'policies', id: policy.id });
                    }}
                  >
                    <span className="dbp-column-name">{policy.name}</span>
                    <span className="dbp-column-type">{policy.command.toUpperCase()}</span>
                    <span className="dbp-chevron" aria-hidden="true">
                      {isOpen ? '▾' : '›'}
                    </span>
                  </button>
                  {isOpen && (
                    <PolicyFields
                      table={table}
                      policy={policy}
                      save={save}
                      onRemoved={() => {
                        setOpen(undefined);
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

// A trigger's fields, open in its row
function TriggerFields({
  editing,
  tableKey,
  table,
  trigger,
  save,
  onRemoved,
}: {
  editing: DatabaseEditing;
  tableKey: string;
  table: TableDef;
  trigger: TriggerDef;
  save: (next: TableDef) => void;
  onRemoved: () => void;
}): ReactElement {
  const set = (patch: Partial<Omit<TriggerDef, 'id'>>): void => {
    save(updateTrigger(table, trigger.id, patch));
  };
  // The page's functions, those returning `trigger` first
  const functions = [...(editing.routines?.() ?? [])].sort(
    (a, b) =>
      Number(b.returns === 'trigger') - Number(a.returns === 'trigger') ||
      a.name.localeCompare(b.name),
  );
  const names = new Set(functions.map((item) => item.name));
  const toggleEvent = (event: TriggerEvent): void => {
    const events = trigger.events.includes(event)
      ? trigger.events.filter((item) => item !== event)
      : EVENTS.filter((item) => item === event || trigger.events.includes(item));
    set({ events, ...(events.includes('update') ? {} : { of: [] }) });
  };

  return (
    <div className="dbp-column-fields">
      <TextField
        label="Name"
        value={trigger.name}
        validate={(text) =>
          text.trim() === ''
            ? 'A name is needed'
            : (table.triggers ?? []).some((t) => t.id !== trigger.id && t.name === text.trim())
              ? `${table.name} has a trigger ${text.trim()}`
              : undefined
        }
        onCommit={(text) => {
          set({ name: text.trim() });
        }}
      />
      <Select
        label="Timing"
        value={trigger.timing}
        options={TIMINGS.map((timing) => ({
          value: timing,
          text: `${timing.charAt(0).toUpperCase()}${timing.slice(1)}`,
        }))}
        onPick={(timing) => {
          set({ timing: timing as TriggerTiming });
        }}
      />
      <div className="dbp-switches" role="group" aria-label="Events">
        {EVENTS.map((event) => (
          <Switch
            key={event}
            label={`${event.charAt(0).toUpperCase()}${event.slice(1)}`}
            on={trigger.events.includes(event)}
            onToggle={() => {
              toggleEvent(event);
            }}
          />
        ))}
      </div>
      {trigger.events.includes('update') && (
        <div className="dbp-field">
          <span className="dbp-label">Update of</span>
          <div className="dbp-switches" role="group" aria-label="Update of">
            {table.columns.map((column) => (
              <Switch
                key={column.id}
                label={column.name}
                on={trigger.of.includes(column.id)}
                onToggle={() => {
                  set({
                    of: trigger.of.includes(column.id)
                      ? trigger.of.filter((id) => id !== column.id)
                      : table.columns
                          .map((c) => c.id)
                          .filter((id) => id === column.id || trigger.of.includes(id)),
                  });
                }}
              />
            ))}
          </div>
        </div>
      )}
      <Select
        label="For each"
        value={trigger.level}
        options={[
          { value: 'row', text: 'Row' },
          { value: 'statement', text: 'Statement' },
        ]}
        onPick={(level) => {
          set({ level: level as TriggerLevel });
        }}
      />
      <Select
        label="Function"
        value={trigger.function}
        options={[
          { value: '', text: 'None' },
          ...(trigger.function !== '' && !names.has(trigger.function)
            ? [{ value: trigger.function, text: `${trigger.function} (missing)` }]
            : []),
          ...functions.map((item) => ({ value: item.name, text: item.name })),
          { value: NEW_FUNCTION, text: 'New trigger function…' },
        ]}
        onPick={(picked) => {
          if (picked !== NEW_FUNCTION) {
            set({ function: picked });
            return;
          }

          // A function returning `trigger` beside the table, picked
          const name = `${table.name}_${trigger.name}_fn`;
          const made = editing.placeRoutine?.(tableKey, {
            ...newRoutineDef(name, 'trigger'),
            body: 'begin\n  return new;\nend;',
          });

          if (made !== undefined) {
            save(updateTrigger(table, trigger.id, { function: made }));
          }
        }}
      />
      <CodeField
        label="Condition"
        value={trigger.when ?? ''}
        placeholder="new.total <> old.total"
        onCommit={(text) => {
          set({ when: text.trim() === '' ? null : text });
        }}
      />
      <TextField
        label="Note"
        value={trigger.note ?? ''}
        onCommit={(text) => {
          set({ note: text.trim() === '' ? null : text.trim() });
        }}
      />
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          save(removeTrigger(table, trigger.id));
          onRemoved();
        }}
      >
        Delete trigger
      </button>
    </div>
  );
}

// The bounds' fields of a partition, by the method
function boundsLabels(method: PartitionMethod): string[] {
  return method === 'range' ? ['From', 'To'] : method === 'hash' ? ['Modulus', 'Remainder'] : [];
}

// A table's partitioning: its method, key, partitions and their bounds
function PartitionFields({
  table,
  partition,
  save,
}: {
  table: TableDef;
  partition: PartitionDef;
  save: (next: TableDef) => void;
}): ReactElement {
  const [count, setCount] = useState('4');
  const set = (patch: Partial<PartitionDef>): void => {
    save(setPartition(table, { ...partition, ...patch }));
  };
  const setPart = (index: number, patch: Partial<PartitionPart>): void => {
    set({
      parts: partition.parts.map((part, at) => (at === index ? { ...part, ...patch } : part)),
    });
  };
  const labels = boundsLabels(partition.method);

  return (
    <div className="dbp-part" aria-label="Partitioning">
      <h3 className="dbp-heading">Partitioning</h3>
      <Select
        label="Method"
        value={partition.method}
        options={METHODS.map((method) => ({ value: method, text: method.toUpperCase() }))}
        onPick={(method) => {
          // Another method's bounds mean nothing: the partitions start again
          set({ method: method as PartitionMethod, parts: [] });
        }}
      />
      <div className="dbp-field">
        <span className="dbp-label">Key</span>
        <div className="dbp-switches" role="group" aria-label="Key">
          {table.columns.map((column) => (
            <Switch
              key={column.id}
              label={column.name}
              on={partition.key.includes(column.id)}
              onToggle={() => {
                set({
                  key: partition.key.includes(column.id)
                    ? partition.key.filter((id) => id !== column.id)
                    : [...partition.key, column.id],
                });
              }}
            />
          ))}
        </div>
      </div>
      <CodeField
        label="Expression"
        value={partition.expression ?? ''}
        rows={1}
        placeholder="Instead of columns: date_trunc('month', placed_at)"
        onCommit={(text) => {
          set({ expression: text.trim() === '' ? null : text.trim() });
        }}
      />
      <div className="dbp-columns-head">
        <h3 className="dbp-heading">Partitions · {partition.parts.length}</h3>
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            set({ parts: [...partition.parts, nextPart(table)] });
          }}
        >
          + Add partition
        </button>
      </div>
      <ul className="dbp-values" aria-label="Partitions">
        {partition.parts.map((part, index) => (
          <li key={`${String(index)}-${part.name}`} className="dbp-value dbp-partition">
            <TextField
              label={`Partition ${String(index + 1)}`}
              value={part.name}
              onCommit={(text) => {
                setPart(index, { name: text.trim() });
              }}
            />
            {!part.default &&
              (partition.method === 'list' ? (
                <TextField
                  label={`Values of ${part.name}`}
                  value={part.bounds.join(', ')}
                  placeholder="'fr', 'be'"
                  onCommit={(text) => {
                    setPart(index, {
                      bounds: text
                        .split(',')
                        .map((value) => value.trim())
                        .filter((value) => value !== ''),
                    });
                  }}
                />
              ) : (
                labels.map((label, at) => (
                  <TextField
                    key={label}
                    className="dbp-narrow"
                    label={`${label} of ${part.name}`}
                    value={part.bounds[at] ?? ''}
                    onCommit={(text) => {
                      const bounds = [part.bounds[0] ?? '', part.bounds[1] ?? ''];
                      bounds[at] = text.trim();
                      setPart(index, { bounds });
                    }}
                  />
                ))
              ))}
            {partition.method !== 'hash' && (
              <Switch
                label="Default"
                on={part.default}
                onToggle={() => {
                  setPart(index, { default: !part.default, bounds: [] });
                }}
              />
            )}
            <button
              type="button"
              className="dbp-remove"
              aria-label={`Remove ${part.name}`}
              title={`Remove ${part.name}`}
              onClick={() => {
                set({ parts: partition.parts.filter((_, at) => at !== index) });
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {partition.method === 'hash' && (
        <div className="dbp-row">
          <TextField
            className="dbp-narrow"
            label="Partitions to make"
            value={count}
            validate={(text) => (/^\d+$/.test(text.trim()) ? undefined : 'A whole number')}
            onCommit={setCount}
          />
          <button
            type="button"
            className="dbp-button"
            onClick={() => {
              const n = Math.min(Math.max(Number(count) || 0, 1), 64);
              set({ parts: hashParts(table, n) });
            }}
          >
            Make {count} partitions
          </button>
        </div>
      )}
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          save(setPartition(table, null));
        }}
      >
        Remove partitioning
      </button>
    </div>
  );
}

// A policy's fields, open in its row
function PolicyFields({
  table,
  policy,
  save,
  onRemoved,
}: {
  table: TableDef;
  policy: PolicyDef;
  save: (next: TableDef) => void;
  onRemoved: () => void;
}): ReactElement {
  const set = (patch: Partial<Omit<PolicyDef, 'id'>>): void => {
    save(updatePolicy(table, policy.id, patch));
  };

  return (
    <div className="dbp-column-fields">
      <TextField
        label="Name"
        value={policy.name}
        validate={(text) =>
          text.trim() === ''
            ? 'A name is needed'
            : (table.policies ?? []).some((p) => p.id !== policy.id && p.name === text.trim())
              ? `${table.name} has a policy ${text.trim()}`
              : undefined
        }
        onCommit={(text) => {
          set({ name: text.trim() });
        }}
      />
      <Select
        label="Command"
        value={policy.command}
        options={COMMANDS.map((command) => ({ value: command, text: command.toUpperCase() }))}
        onPick={(command) => {
          set({ command: command as PolicyCommand });
        }}
      />
      <div className="dbp-switches">
        <Switch
          label="Restrictive"
          on={policy.restrictive}
          onToggle={() => {
            set({ restrictive: !policy.restrictive });
          }}
        />
      </div>
      <TextField
        label="Roles"
        value={policy.roles.join(', ')}
        placeholder="public"
        onCommit={(text) => {
          set({
            roles: text
              .split(',')
              .map((role) => role.trim())
              .filter((role) => role !== ''),
          });
        }}
      />
      <CodeField
        label="Using"
        value={policy.using ?? ''}
        placeholder="owner = current_user"
        onCommit={(text) => {
          set({ using: text.trim() === '' ? null : text });
        }}
      />
      <CodeField
        label="With check"
        value={policy.check ?? ''}
        onCommit={(text) => {
          set({ check: text.trim() === '' ? null : text });
        }}
      />
      <TextField
        label="Note"
        value={policy.note ?? ''}
        onCommit={(text) => {
          set({ note: text.trim() === '' ? null : text.trim() });
        }}
      />
      <button
        type="button"
        className="dbp-danger"
        onClick={() => {
          save(removePolicy(table, policy.id));
          onRemoved();
        }}
      >
        Delete policy
      </button>
    </div>
  );
}
