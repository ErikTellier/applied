// A Database page's sequences and routines in the engine (docs/specs/database-routines.md): the
// bricks they are made as, and what an edit of one object changes in the others, so a rename or a
// delete is one step that leaves the page whole: a function renamed renames the triggers running
// it, a sequence renamed the defaults calling it, a table or a column renamed the owner of the
// sequences it owns, and a table or a column deleted takes the sequences it owns along, as
// PostgreSQL drops them. Pure: it reads the page's objects as given and returns the changes, for
// database-interaction.ts to apply, and is unit tested without the engine.
import { ALIGN_LEFT, BORDER_NONE, ORDER_TOP, SHAPE_RECTANGLE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { tableSize, type BlockTextMeasure } from '../diagrams/database-layout.js';
import { readTable, writeTable, type TableDef } from '../diagrams/database-model.js';
import {
  ownsColumn,
  readRoutine,
  readSequence,
  renamedFunction,
  renamedOwner,
  renamedSequenceDefaults,
  ROLE_ROUTINE,
  ROLE_SEQUENCE,
  writeRoutine,
  writeSequence,
  type RoutineDef,
  type SequenceDef,
} from '../diagrams/database-routines.js';
import { routineSize, sequenceSize } from '../diagrams/database-routines-layout.js';
import type { EditChange } from './board-editor.js';

/** The colours a sequence and a routine are made with: Grey and Orange, as the server's. */
export const SEQUENCE_COLOR = 1;
export const ROUTINE_COLOR = 5;

/** A brick of the page, by its key. */
export interface PageBrick {
  key: string;
  fields: BrickFields;
}

// The fields a sequence's or a routine's brick starts from: a rectangle sized by its definition
const base = (role: number): BrickFields => ({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  fill: 0,
  color: 0,
  border: BORDER_NONE,
  dashed: false,
  text: '',
  textSize: 0,
  align: ALIGN_LEFT,
  shape: SHAPE_RECTANGLE,
  handSized: true,
  points: '',
  order: ORDER_TOP,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  role,
});

/**
 * sequenceBrick
 *
 * Args:    sequence: a definition; x, y: its top-left corner; measure: the blocks' measure;
 *          color: its colour's index
 * Returns: the one brick a sequence is: role 10, sized by its definition
 */
export function sequenceBrick(
  sequence: SequenceDef,
  x: number,
  y: number,
  measure: BlockTextMeasure,
  color = SEQUENCE_COLOR,
): BrickFields {
  const { width, height } = sequenceSize(sequence, measure);
  return { ...base(ROLE_SEQUENCE), x, y, width, height, color, text: writeSequence(sequence) };
}

/**
 * routineBrick
 *
 * Args:    routine: a definition; x, y; measure; color
 * Returns: the one brick a function or a procedure is: role 11, sized by its definition
 */
export function routineBrick(
  routine: RoutineDef,
  x: number,
  y: number,
  measure: BlockTextMeasure,
  color = ROUTINE_COLOR,
): BrickFields {
  const { width, height } = routineSize(routine, measure);
  return { ...base(ROLE_ROUTINE), x, y, width, height, color, text: writeRoutine(routine) };
}

/**
 * sizeOfBlock
 *
 * Args:    role: a brick's (10 or 11); text: its definition; measure: the blocks' measure
 * Returns: its size from its definition, or undefined for another role or a text that is
 *          not a definition
 */
export function sizeOfBlock(
  role: number,
  text: string,
  measure: BlockTextMeasure,
): { width: number; height: number } | undefined {
  if (role === ROLE_SEQUENCE) {
    const sequence = readSequence(text);
    return sequence ? sequenceSize(sequence, measure) : undefined;
  }

  if (role === ROLE_ROUTINE) {
    const routine = readRoutine(text);
    return routine ? routineSize(routine, measure) : undefined;
  }

  return undefined;
}

// A table's update: its text and size, when its definition changed
function tableUpdate(
  brick: PageBrick,
  next: TableDef,
  before: TableDef,
  editId: (key: string) => number | string,
  measure: BlockTextMeasure,
): EditChange[] {
  return next === before
    ? []
    : [
        {
          op: 'update',
          id: editId(brick.key),
          fields: { text: writeTable(next), ...tableSize(next, measure) },
        },
      ];
}

/**
 * ownersFollowing
 *
 * Args:    before, after: a table's definition before and after an edit; bricks: the page's;
 *          editId: a brick's id as a change names it; measure: the blocks' measure
 * Returns: the updates of the sequences it owns, their owner following its rename or its
 *          column's (none when neither changed)
 */
export function ownersFollowing(
  before: TableDef,
  after: TableDef,
  bricks: readonly PageBrick[],
  editId: (key: string) => number | string,
  measure: BlockTextMeasure,
): EditChange[] {
  const changes: EditChange[] = [];

  for (const brick of bricks) {
    if (brick.fields.role !== ROLE_SEQUENCE) {
      continue;
    }

    const sequence = readSequence(brick.fields.text);
    const next = sequence ? renamedOwner(sequence, before, after) : undefined;

    if (sequence && next && next !== sequence) {
      changes.push({
        op: 'update',
        id: editId(brick.key),
        fields: { text: writeSequence(next), ...sequenceSize(next, measure) },
      });
    }
  }

  return changes;
}

/**
 * renameFollowing
 *
 * Args:    role: what was renamed (ROLE_SEQUENCE or ROLE_ROUTINE); from, to: its names; bricks;
 *          editId; measure
 * Returns: the tables' updates following it: a function's triggers, a sequence's nextval
 *          defaults
 */
export function renameFollowing(
  role: number,
  from: string,
  to: string,
  bricks: readonly PageBrick[],
  editId: (key: string) => number | string,
  measure: BlockTextMeasure,
): EditChange[] {
  if (from === to) {
    return [];
  }

  return bricks.flatMap((brick) => {
    const table = brick.fields.role === 1 ? readTable(brick.fields.text) : undefined;

    if (!table) {
      return [];
    }

    const next =
      role === ROLE_ROUTINE
        ? renamedFunction(table, from, to)
        : renamedSequenceDefaults(table, from, to);
    return tableUpdate(brick, next, table, editId, measure);
  });
}

/**
 * ownedSequences
 *
 * Args:    table: a table's name; columns: the names of its columns removed (undefined: the table
 *          itself); bricks: the page's
 * Returns: the keys of the sequences they own, which go with them
 */
export function ownedSequences(
  table: string,
  columns: readonly string[] | undefined,
  bricks: readonly PageBrick[],
): string[] {
  return bricks.flatMap((brick) => {
    if (brick.fields.role !== ROLE_SEQUENCE) {
      return [];
    }

    const sequence = readSequence(brick.fields.text);
    return sequence && ownsColumn(sequence, table, columns) ? [brick.key] : [];
  });
}
