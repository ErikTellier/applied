// The formulas among the words of the object selected, in the inspector (docs/specs/formulas-for-people.md, item 36): for
// each, what it reads as, and whether the text shows the formula, its result or both, or leaves it only written.
import { splitRuns } from '@applied/contracts/rich-text';
import { useState, type ReactElement } from 'react';
import { SHOWN_FORMULA, SHOWN_RESULT } from '../../api/blocks.js';
import type { TextFormulaAsked } from '../../api/text-formulas.js';
import type { Variable } from '../../api/variables.js';
import { changeAmong } from '../../board/among-words.js';
import type { BlockDesk } from '../../board/blocks.js';
import { fieldOf } from '../../board/lines.js';
import { Switch } from '../inspector/controls.js';

// A formula of the text: its number there, the parts shown, its line
interface Held {
  run: number;
  shown: number;
  line: Variable;
}

// What the lines say of a formula, nothing for one they do not know yet
function heldBy(lines: readonly Variable[], run: number): Held[] {
  for (const line of lines) {
    const text = line.texts?.find((one) => one.run === run);

    if (text) {
      return [{ run, shown: text.shown, line }];
    }
  }

  return [];
}

/**
 * AmongSection
 *
 * Args:    desk: the board's blocks; brick: the object's key; lines: the project's
 * Returns: a section for each formula its text holds, in its order; nothing for a text without one
 */
export function AmongSection({
  desk,
  brick,
  lines,
}: {
  desk: BlockDesk;
  brick: string;
  lines: readonly Variable[];
}): ReactElement | null {
  // The text says which there are; what each is comes with the lines, a moment after the text: until then
  // it is as it was
  const runs = splitRuns(desk.host.fieldsOf(brick)?.text ?? '').flatMap((part) =>
    typeof part === 'string' ? [] : [part.id],
  );
  const found = runs.flatMap((run) => heldBy(lines, run));
  const [last, setLast] = useState({ lines, runs: '', held: found });

  if (found.length === runs.length && (last.lines !== lines || last.runs !== runs.join(' '))) {
    setLast({ lines, runs: runs.join(' '), held: found });
  }

  const held =
    last.held.length === runs.length
      ? runs.flatMap((run, at): Held[] => {
          const was = last.held[at];
          return was ? [{ ...was, run }] : [];
        })
      : found;

  return held.length === 0 ? null : (
    <>
      {held.map(({ run, shown, line }, at) => (
        <Among
          key={at}
          line={line}
          shown={shown}
          set={(change) => {
            void changeAmong(desk, brick, run, change).catch(desk.refused);
          }}
        />
      ))}
    </>
  );
}

function Among({
  line,
  shown,
  set,
}: {
  line: Variable;
  shown: number;
  set: (change: Omit<TextFormulaAsked, 'page' | 'of'>) => void;
}): ReactElement {
  const calculated = line.formula !== undefined;
  const title = line.title ?? line.line ?? '';
  const part =
    (bit: number) =>
    (on: boolean): void => {
      const next = on ? shown | bit : shown & ~bit;

      // One that shows nothing could not be found again: one part always stays
      if (next !== 0) {
        set({ shown: next });
      }
    };

  return (
    <section className="line-inspector-section" aria-label="Formula in the text">
      <h3>In the text</h3>
      <p className="block-among">
        {[title, fieldOf(line).replace(/^=\s*/u, '')].filter((part) => part !== '').join(' = ')}
      </p>
      {line.written !== true && (calculated || title !== '') && (
        <>
          <Switch
            label={calculated ? 'Formula' : 'Name'}
            value={(shown & SHOWN_FORMULA) !== 0}
            set={part(SHOWN_FORMULA)}
          />
          {calculated && (
            <Switch label="Result" value={(shown & SHOWN_RESULT) !== 0} set={part(SHOWN_RESULT)} />
          )}
        </>
      )}
      {calculated && (
        <Switch
          label="Only written"
          value={line.written === true}
          set={(written) => {
            set({ written });
          }}
        />
      )}
    </section>
  );
}
