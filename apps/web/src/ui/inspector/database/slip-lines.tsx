// What is wrong with the object selected, in its own panel (docs/specs/one-simple-app.md, item 8): a line for
// each, in the words the server says it with. One on a trigger, on a rule of the rows, opens it below. What is
// only not described yet is not wrong: the search lists it, with "to check".
import type { ReactElement } from 'react';
import type { PageMark } from '../../../api/database.js';
import { keyOf } from '../../../board/live-layer.js';
import type { DatabaseDesk, DeskState } from '../../../database/editing/desk.js';
import { UNSAID } from '../../../database/slips.js';
import { askLine } from './open-line.js';
import { lineOfMark } from './mark-line.js';
import { Glyph } from './parts.js';

/**
 * SlipLines
 *
 * Args:    desk; state: the desk's, with what is selected and the page's marks
 * Returns: the lines, nothing for an object nothing is found of
 */
export function SlipLines({
  desk,
  state: { marks, model, target, column },
}: {
  desk: DatabaseDesk;
  state: DeskState;
}): ReactElement | null {
  const at = target && (target.kind === 'relation' ? target.key : desk.keyOf(target.key));
  const isHere = (mark: PageMark): boolean =>
    mark.rule !== UNSAID &&
    desk.placeOfMark(mark)?.key === at &&
    (column === undefined || mark.column === column);
  const slips = at === undefined ? [] : marks.filter(isHere);

  return slips.length === 0 ? null : (
    <ul className="db-insp-slips" aria-label="To check">
      {slips.map((mark) => {
        const line = lineOfMark(mark, model.page, (key) => blockOf(model, key));

        return (
          <li key={mark.text}>
            <Glyph name="slip" size={14} />
            {line && mark.brick !== undefined ? (
              <button
                type="button"
                onClick={() => {
                  askLine(line, { block: keyOf(mark.brick ?? 0) });
                }}
              >
                {mark.text}
              </button>
            ) : (
              <span>{mark.text}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const blockOf = (
  model: DeskState['model'],
  key: string,
): ReturnType<Parameters<typeof lineOfMark>[2]> =>
  (model.tables.get(key) ?? model.views.get(key))?.def;
