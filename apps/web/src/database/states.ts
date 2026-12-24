// What of a page is planned, or to be removed (docs/specs/database-diagram.md, item 17): what stays lit
// when the page shows that alone, the rest being left as a faint ground, so that one still sees where a
// thing to come goes. Pure: the page's panel has the switch (ui/inspector/database/page.tsx), view.ts lights it.
import type { State } from '@applied/contracts/database';
import type { Focus } from './focus.js';
import type { DatabaseModel } from './model.js';

/** A state the page can show alone. */
export type Shown = Exclude<State, 'inPlace'>;

/**
 * inState
 *
 * Args:    model: a page's; state: the one shown
 * Returns: the tables, the types, the views and the groups of that state, or with a column or a table of it, and its
 *          relations, those of a table of that state with them; its columns as the rows lit; and how many
 *          things are of it. A group's tables and types are of its state unless they say their own
 */
export function inState(model: DatabaseModel, state: Shown): Focus & { count: number } {
  const blocks = new Set<string>();
  const relations = new Set<string>();
  const rows: { key: string; column: number }[] = [];
  const whole = new Set<string>();
  let count = 0;

  for (const [key, { def }] of model.groups) {
    if (def.state === state) {
      count += 1;
      whole.add(key);
    }
  }

  for (const [key, { def, parent }] of model.tables) {
    if (
      def.state === state ||
      (def.state === 'inPlace' && parent !== undefined && whole.has(parent))
    ) {
      count += def.state === state ? 1 : 0;
      whole.add(key);
      blocks.add(key);
      continue;
    }

    for (const column of def.columns) {
      if (column.state === state) {
        count += 1;
        blocks.add(key);
        rows.push({ key, column: column.id });
      }
    }
  }

  for (const [key, { def, parent }] of [...model.types, ...model.views]) {
    if (
      def.state === state ||
      (def.state === 'inPlace' && parent !== undefined && whole.has(parent))
    ) {
      count += def.state === state ? 1 : 0;
      blocks.add(key);
    }
  }

  for (const [key, { from, to, def }] of model.relations) {
    if (def.state === state) {
      count += 1;
      relations.add(key);
    } else if (whole.has(from) || whole.has(to)) {
      relations.add(key);
    }
  }

  return { blocks, relations, rows, count };
}
