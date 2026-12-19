// What a line is told beside its value (docs/specs/formulas.md, items 31, 32 and 36): what a value may be off
// by, and in a calculation, whether it is an input, a step or a result, whether its value is given to the
// arrows, and whether each arrow may have its own. And the copies of a calculation, each with its inputs
// (docs/specs/variables-pages.md, item 23).
//
// The tolerance and the arrows are Advanced's: Simplified calculates with them all the same, and says so when
// one is set.
import type { ReactElement } from 'react';
import type { VariableSection } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { LinePart, Variable, VariableChange } from '../../api/variables.js';
import { copyLines } from '../../board/blocks.js';
import { Switch } from '../inspector/controls.js';
import { useSimplified } from '../shell/mode.js';
import { TypedField } from './typed-field.js';

/**
 * Tolerance
 *
 * Args:    line: a value given; onSet: its tolerance kept, null for none
 * Returns: the field of what it may be off by; nothing in Simplified for a value without any
 */
export function Tolerance({
  line,
  onSet,
}: {
  line: Variable;
  onSet: (tolerance: string | null) => void;
}): ReactElement | null {
  const simplified = useSimplified();

  if (simplified && line.tolerance === undefined) {
    return null;
  }

  return (
    <section className="line-inspector-section" aria-label="Tolerance">
      <TypedField
        key={`${String(line.id)}-${line.tolerance ?? ''}`}
        label="± off by"
        value={line.tolerance ?? ''}
        empties
        placeholder="2 % or 0.1 mm"
        tip="What the value may be off by, either way: what reads it gives a range, and a test says whether it holds in every case"
        set={(typed) => {
          onSet(typed === '' ? null : typed.replace(/^±\s*/u, ''));
        }}
      />
    </section>
  );
}

const PARTS: readonly { value: LinePart; label: string; tip: string }[] = [
  { value: 'input', label: 'An input', tip: 'Each copy has its own' },
  { value: 'step', label: 'A step', tip: 'Calculated, and not shown' },
  { value: 'result', label: 'A result', tip: 'Shown in the block of each copy' },
];

/**
 * CalculationMarks
 *
 * Args:    line: a line of a calculation; onChange: its marks changed
 * Returns: what it is there
 */
export function CalculationMarks({
  line,
  onChange,
}: {
  line: Variable;
  onChange: (change: VariableChange) => void;
}): ReactElement {
  const simplified = useSimplified();
  const { id, part = 'step', given, perArrow = false } = line;

  return (
    <section className="line-inspector-section" aria-label="In the calculation">
      <h3>In the calculation</h3>
      <label className="formula-field">
        <span>It is</span>
        <select
          aria-label="What the line is in the calculation"
          value={part}
          title={PARTS.find(({ value }) => value === part)?.tip}
          onChange={(event) => {
            onChange({ id, part: event.target.value as LinePart });
          }}
        >
          {PARTS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!simplified && part === 'input' && (
        <Switch
          label="Each arrow may have its own"
          tip="Set on an arrow with the arrow selected: 3 on one, 1 on another"
          value={perArrow}
          set={(on) => {
            onChange({ id, perArrow: on });
          }}
        />
      )}
      {!simplified && part !== 'input' && (
        <label className="formula-field">
          <span>Given to</span>
          <select
            aria-label="Given to the arrows"
            title="The value the arrows of each copy carry"
            value={given ?? ''}
            onChange={(event) => {
              const to = event.target.value;
              onChange({ id, given: to === 'arriving' || to === 'leaving' ? to : null });
            }}
          >
            <option value="">No arrow</option>
            <option value="arriving">The arrows that arrive</option>
            <option value="leaving">The arrows that leave</option>
          </select>
        </label>
      )}
    </section>
  );
}

/**
 * Copies
 *
 * Args:    of: a calculation; lines, sections, pages: the project's; onGo: a line of a copy shown
 * Returns: its copies, each with its inputs
 */
export function Copies({
  of,
  lines,
  sections,
  pages,
  onGo,
}: {
  of: VariableSection;
  lines: readonly Variable[];
  sections: readonly VariableSection[];
  pages: readonly NotebookPage[];
  onGo: (id: number) => void;
}): ReactElement {
  const copies = sections.filter((section) => section.copyOf === of.id);

  return (
    <section className="line-inspector-section" aria-label={`Copies of ${of.title}`}>
      <h3>
        {copies.length === 0
          ? 'No copy yet'
          : copies.length === 1
            ? '1 copy'
            : `${String(copies.length)} copies`}
      </h3>
      <ul className="line-inspector-rows">
        {copies.map((copy) => {
          const inputs = copyLines(copy.id, 'input', lines);
          const first = inputs[0] ?? lines.find((line) => line.section === copy.id);

          return (
            <li key={copy.id}>
              <button
                type="button"
                className="line-inspector-name"
                title={`Go to ${copy.title}, on ${pages.find(({ id }) => id === copy.page)?.title ?? 'another page'}`}
                onClick={() => {
                  if (first) {
                    onGo(first.id);
                  }
                }}
              >
                {copy.title}
              </button>
              <span>
                {inputs
                  .map(
                    (line) =>
                      `${line.line ?? line.name} ${line.result?.text ?? line.result?.error ?? ''}`,
                  )
                  .join(', ')}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
