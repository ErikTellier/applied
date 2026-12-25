// Where the marks of a page are (docs/specs/database-diagram.md, item 18): the server says what is surely a
// slip and on which brick, column or relation (api/database.ts, PageMark); here is which words of which
// table are underlined for it, and which object's panel says it. A slip whose table or relation is
// gone meanwhile is neither. Pure: table-paint.ts underlines, the panel of what is wrong says it.
import type { PageMark } from '../api/database.js';
import type { DatabaseModel } from './model.js';

/** The words of a block underlined: its `name`, a column's name `c<number>`, a column's type `t<number>`. */
export type Slips = ReadonlySet<string>;

/** Where a mark is: a block and its column, or a relation, by their keys. */
export interface MarkPlace {
  key: string;
  column?: number;
}

const NO_TYPE = 'noType';

/** The rule of what is only not described yet: not a slip, listed apart. */
export const UNSAID = 'noPurpose';

/**
 * placeOfMark
 *
 * Args:    mark: a page's; model: the page's; idOf: the saved id of a relation by its key
 * Returns: where it is, undefined when that is gone
 */
export function placeOfMark(
  { brick, column, arrow }: PageMark,
  model: DatabaseModel,
  idOf: (key: string) => number | undefined,
): MarkPlace | undefined {
  if (brick !== undefined) {
    const key = `#${String(brick)}`;
    const def = (model.tables.get(key) ?? model.views.get(key))?.def;

    return def && (column === undefined || def.columns.some(({ id }) => id === column))
      ? { key, ...(column === undefined ? {} : { column }) }
      : undefined;
  }

  // Of the page itself: a role, a function
  if (arrow === undefined) {
    return undefined;
  }

  const key = [...model.relations.keys()].find((one) => idOf(one) === arrow);
  return key === undefined ? undefined : { key };
}

/**
 * slipsOf
 *
 * Args:    marks; model; idOf: as placeOfMark's
 * Returns: the words underlined, by block: a table's name for what is wrong with the whole of it, the name of
 *          a column without a type, the two types that differ on a relation
 */
export function slipsOf(
  marks: readonly PageMark[],
  model: DatabaseModel,
  idOf: (key: string) => number | undefined,
): Map<string, Slips> {
  const slips = new Map<string, Set<string>>();
  const underline = (key: string, words: string): void => {
    slips.set(key, (slips.get(key) ?? new Set()).add(words));
  };

  for (const mark of marks) {
    const place = mark.underlined ? placeOfMark(mark, model, idOf) : undefined;
    const relation = place && model.relations.get(place.key);

    if (relation) {
      const typeIn = (table: string, id: number): string =>
        model.tables.get(table)?.def.columns.find((column) => column.id === id)?.type ?? '';

      for (const [pointing, pointed] of relation.def.pairs) {
        if (typeIn(relation.from, pointing) !== typeIn(relation.to, pointed)) {
          underline(relation.from, `t${String(pointing)}`);
          underline(relation.to, `t${String(pointed)}`);
        }
      }
    } else if (place) {
      underline(
        place.key,
        mark.rule === NO_TYPE && place.column !== undefined ? `c${String(place.column)}` : 'name',
      );
    }
  }

  return slips;
}
