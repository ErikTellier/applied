// What the side panel and the ribbon's Database tabs ask of the engine beyond DatabaseEditing
// (docs/specs/database-editor.md, items 12, 18 and 19): the commands that touch more than one
// definition (a group around tables, a join table, a relation's ends swapped) and a group's own
// data, which DatabaseEditing does not carry. The engine's interaction part provides them; each
// is optional, so a control whose command is not there yet shows disabled ("Coming soon") instead
// of doing nothing. Also the panel's view of a selection: which tab of the ribbon it shows, and
// how a selection is told from another.
import type { DatabaseSelection } from '../../diagrams/database-model.js';

/**
 * DatabaseActions
 *
 * Usage:  the engine's commands the panel and the ribbon wire by name. Keys are the bricks' and
 * arrows' live keys, as DatabaseEditing's. Every command is one change of the board (one undo
 * step).
 */
export interface DatabaseActions {
  /** Duplicates what is selected (Ctrl+D): tables with their columns and the relations between them. */
  duplicate?: () => void;
  /** Makes a group around the tables selected, its name being written (G). */
  group?: () => void;
  /** Ungroups a group: its tables stay where they are. */
  ungroup?: (group: string) => void;
  /** Arranges a group's tables inside it, as Arrange every table does the page's. */
  arrangeGroup?: (group: string) => void;
  /** The page's groups, by name, for a table's Group list. */
  groups?: () => { key: string; name: string }[];
  /** The group a table is in, or undefined. */
  groupOf?: (table: string) => string | undefined;
  /** Puts a table in a group (its key), in a new one ('new', its name being written), or out of any (null). */
  joinGroup?: (table: string, group: string | null) => void;
  /** A group's name, and its tables' keys. */
  groupName?: (group: string) => string;
  groupTables?: (group: string) => string[];
  /** Renames a group. */
  renameGroup?: (group: string, name: string) => void;
  /** Swaps a relation's direction: its start becomes its end, its cardinality turned with it. */
  swapRelation?: (relation: string) => void;
  /** Makes the join table of a many-to-many relation, and its two relations, in its place. */
  makeJoinTable?: (relation: string) => void;
  /**
   * One model on several pages (docs/specs/database-model-pages.md): the pages a table or an
   * enum is on (none when its model has no view), one opened on it, the tables one relation away
   * from those selected that this page lacks and their adding, and Delete from model.
   */
  pagesOf?: (key: string) => { id: number; title: string; here: boolean }[];
  showOn?: (page: number, key: string) => void;
  relatedCount?: () => number;
  addRelated?: () => void;
  deleteFromModel?: () => void;
  /** Whether the page is a view of a model (Delete then removes from the page only). */
  onView?: boolean;
}

/** A Database selection's ribbon tab, by what is selected. */
export type DatabaseTabName = 'Table' | 'Column' | 'Relation' | 'Enum' | 'Group' | 'Selection';

/**
 * databaseTabName
 *
 * Args:    selection: what is selected on a Database page
 * Returns: the ribbon's tab it shows (item 19): one table a Table, columns a Column, a relation, an
 *          enum or a group theirs, several tables or several kinds a Selection; undefined for none
 *          (the whiteboard's tabs then show an annotation's)
 */
export function databaseTabName(selection: DatabaseSelection): DatabaseTabName | undefined {
  switch (selection.kind) {
    case 'none':
      return undefined;
    case 'tables':
      return selection.keys.length === 1 ? 'Table' : 'Selection';
    case 'columns':
      return 'Column';
    case 'relation':
      return 'Relation';
    case 'enum':
      return 'Enum';
    case 'group':
      return 'Group';
    case 'mixed':
      return 'Selection';
  }
}

/**
 * selectionId
 *
 * Args:    selection: what is selected
 * Returns: a text that differs when the selection does (its kind and its keys), so the panel
 *          opens again on a new selection after being closed
 */
export function selectionId(selection: DatabaseSelection): string {
  return JSON.stringify(selection);
}
