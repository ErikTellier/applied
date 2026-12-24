// Who may do what, a line by role (docs/specs/database-behaviour.md, item 6): the switches of what a right is
// over, four of a table or a view, one of a function, two of a schema; then, a line open, what it is for, the
// columns alone it is on, what was taken back on purpose. The same section for a table, a view, a function and
// a schema, whose rights are written the same way.
import { useState, type ReactElement } from 'react';
import {
  COLUMN_ACTIONS,
  EVERYONE,
  type ColumnAction,
  type RightDef,
  type RoleDef,
} from '@applied/contracts/database';
import { accessOf, type Access } from '../../../database/access.js';
import {
  addRole,
  deleteRight,
  editFunctionRights,
  editRights,
  editSchemaRights,
  explainRight,
  grant,
  type RightsEdit,
} from '../../../database/behaviour-edits.js';
import type { DatabaseDraft } from '../../../database/draft.js';
import type { DatabaseDesk } from '../../../database/editing/desk.js';
import { sameName } from '../../../database/table-edits.js';
import {
  IconButton,
  IconChoices,
  MenuButton,
  PlusIcon,
  Section,
  Switch,
  type IconChoice,
} from '../controls.js';
import { askLine, sameLine, type Line } from './open-line.js';
import { Chips, Glyph, Item, Labelled, Lines, Sign, TextRow } from './parts.js';

/** What a right is on. */
type RightsOf = { block: string } | { function: number } | { schema: string };

/** What an action is called: its switch's name, what the role does then, its icon. */
interface ActionFace {
  action: string;
  label: string;
  does: string;
  icon: ReactElement;
}

const READ: ActionFace = {
  action: 'select',
  label: 'Read',
  does: 'reads',
  icon: <Glyph name="view" size={15} />,
};
const FOUR: readonly ActionFace[] = [
  READ,
  { action: 'insert', label: 'Add', does: 'adds', icon: <Glyph name="plus" size={15} /> },
  { action: 'update', label: 'Change', does: 'changes', icon: <Glyph name="pen" size={15} /> },
  { action: 'delete', label: 'Delete', does: 'deletes', icon: <Glyph name="trash" size={15} /> },
];
// Seldom said, and shown only where they are: to point at it from another table, and to put triggers on it
const TWO: readonly ActionFace[] = [
  {
    action: 'references',
    label: 'Point at it',
    does: 'references',
    icon: <Glyph name="link" size={15} />,
  },
  { action: 'trigger', label: 'Add triggers', does: 'adds', icon: <Glyph name="bolt" size={15} /> },
];
const EMPTY: ActionFace = {
  action: 'truncate',
  label: 'Empty it whole',
  does: 'empties',
  icon: <Sign name="empty" size={15} />,
};
const CALL: readonly ActionFace[] = [
  { action: 'execute', label: 'Call', does: 'calls', icon: <Glyph name="function" size={15} /> },
];
const IN_SCHEMA: readonly ActionFace[] = [
  { action: 'usage', label: 'Use', does: 'uses', icon: <Glyph name="view" size={15} /> },
  { action: 'create', label: 'Make things', does: 'makes', icon: <Glyph name="plus" size={15} /> },
];

/** The actions of a rule on the rows, as the rights' (rows.tsx). */
export const ROW_ACTIONS = FOUR;

// Whether a line says something of an action
const says = ({ given, partly, taken }: RightDef<string>, action: string): boolean =>
  [...given, ...taken, ...partly.map((one) => one.action)].includes(action);

// What a switch says of itself after the action's name
const SAID: Record<Exclude<Access, undefined>, string> = {
  given: '',
  partly: ', some columns',
  taken: ', taken back',
};

/** The rights of something changed in a draft; whether there was something to change. */
function applied(
  desk: DatabaseDesk,
  draft: DatabaseDraft,
  of: RightsOf,
  edit: RightsEdit,
): boolean {
  if ('block' in of) {
    const key = desk.keyOf(of.block);
    const table = draft.table(key);
    const view = draft.viewOf(key);
    const def = table ?? view;
    const now = def && editRights(def, edit);

    if (!now || now === def) {
      return false;
    }

    if (now.kind === 'table') {
      draft.setTable(key, now);
    } else {
      draft.setView(key, now);
    }

    return true;
  }

  const page =
    'function' in of
      ? editFunctionRights(draft.page, of.function, edit)
      : editSchemaRights(draft.page, of.schema, edit);

  if (page === draft.page) {
    return false;
  }

  draft.setPage(page);
  return true;
}

/**
 * AccessLines
 *
 * Args:    desk; of: what the rights are on; rights: them; columns: those a right may be on alone, none for
 *          what has none; open, toggle: the line open, of the panel's lines, none for lines that open by themselves
 * Returns: a line by role
 */
function AccessLines({
  desk,
  of,
  rights,
  columns = [],
  open,
  toggle,
}: {
  desk: DatabaseDesk;
  of: RightsOf;
  rights: readonly RightDef<string>[];
  columns?: readonly { value: number; name: string }[];
  open?: Line | undefined;
  toggle?: (line: Line) => void;
}): ReactElement {
  const usual = 'block' in of ? FOUR : 'function' in of ? CALL : IN_SCHEMA;
  const change = (edit: RightsEdit): void => {
    desk.edit((draft) => applied(desk, draft, of, edit));
  };

  return (
    <Lines label="roles" of={rights} isOpen={({ id }) => sameLine(open, { kind: 'right', id })}>
      {(right) => {
        const { id, role, purpose } = right;
        const line: Line = { kind: 'right', id };
        // Before the usual ones, which stay one under the other
        const faces = [...TWO.filter(({ action }) => says(right, action)), ...usual];

        return (
          <Item
            key={id}
            name={`rights of ${role}`}
            tip={purpose === '' ? role : `${role}\n${purpose}`}
            icon={<Glyph name="role" size={14} />}
            face={<span className="db-insp-words">{role}</span>}
            {...(toggle
              ? {
                  opened: sameLine(open, line),
                  toggle: () => {
                    toggle(line);
                  },
                }
              : {})}
            beside={
              <span className="db-insp-switches">
                {faces.map(({ action, label, icon }) => {
                  const access = accessOf(rights, role, action);
                  const too = access === 'partly' && right.taken.includes(action);

                  return (
                    <button
                      key={action}
                      type="button"
                      className={`${access ?? 'none'}${too ? ' taken-too' : ''}`}
                      aria-label={`${role}: ${label}`}
                      aria-pressed={access === 'given' || access === 'partly'}
                      title={`${label}${access === undefined ? '' : SAID[access]}${
                        too ? ', taken back on the whole' : ''
                      }`}
                      onClick={() => {
                        const on = access === 'given' || access === 'partly';
                        // What was taken back on the whole stays so
                        change((held) => grant(held, role, action, on ? { columns: [] } : 'given'));
                      }}
                    >
                      {icon}
                    </button>
                  );
                })}
              </span>
            }
            remove={() => {
              change((held) => deleteRight(held, role));
            }}
            actions={<GoToRole desk={desk} role={role} />}
          >
            <TextRow
              label="Description"
              of={`the rights of ${role}`}
              bare
              lines
              tall={purpose !== ''}
              value={purpose}
              hint="What for"
              set={(said) => {
                change((held) => explainRight(held, role, said));
              }}
            />
            {columns.length > 0 && (
              <Partly right={right} columns={columns} faces={faces} change={change} />
            )}
            {'block' in of && (
              <Switch
                label={EMPTY.label}
                value={right.given.includes(EMPTY.action)}
                set={(on) => {
                  change((held) => grant(held, role, EMPTY.action, on ? 'given' : 'none'));
                }}
              />
            )}
            <Labelled label="Taken back">
              <IconChoices<string>
                label="Taken back"
                value={undefined}
                choices={[...faces, ...('block' in of ? [EMPTY] : [])].map(
                  ({ action, label, icon }) => ({ label, value: action, icon }),
                )}
                pressed={({ value = '' }) => right.taken.includes(value)}
                choose={(action) => {
                  change((held) =>
                    grant(held, role, action, right.taken.includes(action) ? 'untaken' : 'taken'),
                  );
                }}
              />
            </Labelled>
          </Item>
        );
      }}
    </Lines>
  );
}

const partlyOf = (faces: readonly ActionFace[]): IconChoice<ColumnAction>[] =>
  faces.flatMap(({ action, label, icon }) => {
    const value = COLUMN_ACTIONS.find((one) => one === action);
    return value ? [{ label: `${label}, which columns`, value, icon }] : [];
  });

// The columns a role may read, add or change alone, one action at a time: all of them pressed for one given whole
function Partly({
  right,
  columns,
  faces,
  change,
}: {
  right: RightDef<string>;
  columns: readonly { value: number; name: string }[];
  faces: readonly ActionFace[];
  change: (edit: RightsEdit) => void;
}): ReactElement {
  const [chosen, setChosen] = useState<ColumnAction | undefined>(undefined);
  const shown = chosen ?? right.partly[0]?.action;
  const on = right.partly.find(({ action }) => action === shown)?.columns;
  const whole = shown !== undefined && right.given.includes(shown);
  const does = faces.find(({ action }) => action === shown)?.does ?? '';

  return (
    <>
      <Labelled label="Columns">
        <IconChoices<ColumnAction>
          label="Columns"
          value={shown}
          choices={partlyOf(faces)}
          choose={(action) => {
            setChosen(chosen === action ? undefined : action);
          }}
        />
      </Labelled>
      {shown && (
        <>
          <span className="insp-muted">
            {`${right.role} ${does} ${on ? 'only' : whole ? 'every column' : 'none of them'}`}
          </span>
          <Chips
            label={`Columns ${right.role} ${does}`}
            all={columns}
            chosen={on ?? (whole ? columns.map(({ value }) => value) : [])}
            set={(only) => {
              change((held) => grant(held, right.role, shown, { columns: only }));
            }}
          />
        </>
      )}
    </>
  );
}

// From a role named in a line to its own, in the page's panel
function GoToRole({ desk, role }: { desk: DatabaseDesk; role: string }): ReactElement | undefined {
  const id = desk.get().model.page.roles.find(({ name }) => sameName(name, role))?.id;

  return (
    <IconButton
      label={`Go to the role ${role}`}
      icon={<Sign name="go" />}
      disabled={id === undefined ? 'It is not among the roles of the page' : undefined}
      press={() => {
        if (id !== undefined) {
          goToLine(desk, { kind: 'role', id });
        }
      }}
    />
  );
}

/** The page's panel shown, on the line of a role or a function. */
export function goToLine(desk: DatabaseDesk, line: Line): void {
  askLine(line, { page: desk.pageId });
}

/**
 * AddRight
 *
 * Args:    desk; of: what the right is on; rights: those there are; writing: called to have a new role's name written
 * Returns: the button that gives a role its first right, to be chosen among those without a line
 */
function AddRight({
  desk,
  of,
  rights,
  writing,
}: {
  desk: DatabaseDesk;
  of: RightsOf;
  rights: readonly RightDef<string>[];
  writing: () => void;
}): ReactElement {
  const { roles } = desk.get().model.page;
  const free = [...roles.map(({ name }) => name), EVERYONE].filter(
    (name) => !rights.some(({ role }) => sameName(role, name)),
  );

  return (
    <MenuButton
      label="Add a role"
      icon={<PlusIcon />}
      entries={[
        ...free.map((name) => ({
          label: name,
          icon: <Glyph name="role" size={14} />,
          note: name === EVERYONE ? 'everyone' : undefined,
          choose: () => {
            desk.edit((draft) =>
              applied(desk, draft, of, (held) => grant(held, name, firstOf(of), 'given')),
            );
          },
        })),
        { label: 'New role', icon: <PlusIcon />, apart: free.length > 0, choose: writing },
      ]}
    />
  );
}

// What a role is given first, a line saying something at least
const firstOf = (of: RightsOf): string =>
  'block' in of ? 'select' : 'function' in of ? 'execute' : 'usage';

/**
 * AccessSection
 *
 * Args:    as AccessLines'; title: its title; within: whether it is a part of a line rather than a section
 * Returns: the rights by role, and what adds one, a role that is not there yet being made in the same step
 */
export function AccessSection({
  title = 'Access',
  within = false,
  ...lines
}: Parameters<typeof AccessLines>[0] & { title?: string; within?: boolean }): ReactElement {
  const { desk, of, rights } = lines;
  const [writing, setWriting] = useState(false);
  const add = (
    <AddRight
      desk={desk}
      of={of}
      rights={rights}
      writing={() => {
        setWriting(true);
      }}
    />
  );
  const body = (
    <>
      {rights.length > 0 && <AccessLines {...lines} />}
      {writing && (
        <TextRow
          label="New role"
          bare
          value=""
          hint="Its name"
          set={(name) => {
            desk.edit((draft) => {
              const known: RoleDef | undefined = draft.page.roles.find((one) =>
                sameName(one.name, name),
              );

              if (!known && !sameName(name, EVERYONE)) {
                const made = addRole(draft.page, { name });

                if (!made) {
                  return false;
                }

                draft.setPage(made.page);
              }

              return applied(desk, draft, of, (held) => grant(held, name, firstOf(of), 'given'));
            });
          }}
          done={() => {
            setWriting(false);
          }}
        />
      )}
    </>
  );

  return within ? (
    <div role="group" aria-label={title} className="db-insp-within">
      <div className="db-insp-within-title">
        <span>{title}</span>
        {add}
      </div>
      {body}
    </div>
  ) : (
    <Section title={title} actions={add}>
      {body}
    </Section>
  );
}
