// The inspector of a block that shows a copy of a calculation, and of an arrow that carries a value
// (docs/specs/formulas.md, items 27 to 33): the copy's name and its own inputs, the calculation's formulas
// with what they give here, and the arrows of the block with what each carries; of an arrow, what it carries
// and who gives it, the inputs it has for itself, and its label, which may be a formula.
import { formulaOf } from '../../board/line-cells.js';
import { rangeWords } from '../../api/line-lookups.js';
import type { ReactElement } from 'react';
import type { ArrowLine, LineResult, VariableSection } from '../../api/lines.js';
import type { Variable } from '../../api/variables.js';
import { arrowKeyOf } from '../../board/arrows.js';
import { copyLines, type BlockDesk } from '../../board/blocks.js';
import { fieldOf, inputOf, nameOf } from '../../board/lines.js';
import { useSimplified } from '../shell/mode.js';
import type { Choice } from '../variables-page/proposals.js';
import { TypedField } from '../variables-page/typed-field.js';

// What the sections are given: the desk, the object's key, the project's lines, and the names a formula may
// read here
interface SectionProps {
  desk: BlockDesk;
  brick: string;
  lines: readonly Variable[];
  names: ReadonlyMap<string, Variable>;
  choices: readonly Choice[];
}

const words = (result: LineResult | undefined): string => result?.error ?? result?.text ?? '';
const own = (line: Variable): string => nameOf(line);

/**
 * CopySection
 *
 * Args:    copy: the copy the block shows; sections, arrows: the project's; ends: the bricks an arrow goes
 *          from and to, by their ids; titleOf: what a brick is called
 * Returns: its name and inputs, the calculation, its arrows
 */
export function CopySection({
  desk,
  brick,
  copy,
  sections,
  lines,
  choices,
  arrows,
  ends,
  titleOf,
}: SectionProps & {
  copy: VariableSection;
  sections: readonly VariableSection[];
  arrows: readonly ArrowLine[];
  ends: (arrow: number) => { from: number | undefined; to: number | undefined } | undefined;
  titleOf: (id: number | undefined) => string;
}): ReactElement {
  const of = sections.find((section) => section.id === copy.copyOf);
  const count = sections.filter((section) => section.copyOf === copy.copyOf).length;
  const inputs = copyLines(copy.id, 'input', lines);
  const formulas = lines
    .filter((line) => line.section === copy.id && line.part !== 'input')
    .sort((a, b) => a.ord - b.ord || a.id - b.id);
  const id = desk.idOf(brick);
  const around = arrows.flatMap((arrow) => {
    const end = ends(arrow.arrow);
    const way =
      end === undefined || id === undefined
        ? undefined
        : end.to === id
          ? 'in'
          : end.from === id
            ? 'out'
            : undefined;
    return way === undefined ? [] : [{ arrow, way, other: way === 'in' ? end?.from : end?.to }];
  });

  return (
    <>
      <section className="line-inspector-section" aria-label="This copy">
        <h3>
          <span className="copy-diamond" aria-hidden="true">
            ◆
          </span>{' '}
          {of?.title ?? 'A calculation'}
          <span className="vp-muted">
            {' '}
            {count === 1 ? 'Calculation, 1 copy' : `Calculation, ${String(count)} copies`}
          </span>
        </h3>
        <TypedField
          key={`name-${copy.title}`}
          label="Name"
          value={copy.title}
          tip={`What the others read it by: ${copy.title}.${own(formulas.at(-1) ?? inputs[0] ?? ({ name: 'result' } as Variable))}`}
          set={(name) => {
            void desk.set([{ key: brick, change: { name } }]);
          }}
        />
        {inputs.map((line) => (
          <TypedField
            key={`${String(line.id)}-${fieldOf(line)}`}
            label={own(line)}
            value={fieldOf(line)}
            choices={choices}
            set={(input) => {
              void desk.set([{ key: brick, change: { inputs: { [line.id]: input } } }]);
            }}
          />
        ))}
      </section>
      <section className="line-inspector-section" aria-label="The calculation">
        <h3>The calculation</h3>
        <ul className="copy-formulas">
          {formulas.map((line) => (
            <li key={line.id}>
              <button
                type="button"
                className="line-inspector-name"
                title={`Go to ${own(line)}: changed there, it changes in all the copies`}
                onClick={() => {
                  desk.go(line.source ?? line.id);
                }}
              >
                {own(line)}
              </button>
              <span>{formulaOf(line)}</span>
              <strong data-error={line.result?.error !== undefined}>{words(line.result)}</strong>
              {rangeWords(line.result) && <small>{rangeWords(line.result)}</small>}
            </li>
          ))}
        </ul>
      </section>
      {around.length > 0 && (
        <section className="line-inspector-section" aria-label="Arrows">
          <h3>Arrows</h3>
          <ul className="line-inspector-rows">
            {around.map(({ arrow, way, other }) => (
              <li key={arrow.arrow}>
                <button
                  type="button"
                  className="line-inspector-name"
                  title="Select the arrow"
                  onClick={() => {
                    desk.select(arrowKeyOf(arrow.arrow));
                  }}
                >
                  {way === 'in' ? `in, from ${titleOf(other)}` : `out, to ${titleOf(other)}`}
                </button>
                <span>{words(arrow.result)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/**
 * ArrowSection
 *
 * Args:    carried: what the arrow carries, undefined for nothing
 * Returns: the value and who gives it, its own inputs (Advanced), its label
 */
export function ArrowSection({
  desk,
  brick,
  lines,
  choices,
  carried,
}: SectionProps & { carried: ArrowLine | undefined }): ReactElement {
  const simplified = useSimplified();
  const line = (id: number | undefined): Variable | undefined =>
    id === undefined ? undefined : lines.find((one) => one.id === id);
  const giver = line(carried?.giver);
  const label = line(carried?.line);
  const formula = label ? `= ${inputOf(label).replace(/^=\s*/u, '')}` : '';

  return (
    <>
      {carried && (
        <section className="line-inspector-section" aria-label="Carries">
          <h3>Carries</h3>
          <p
            className={
              carried.result.error === undefined ? 'line-inspector-result' : 'line-inspector-error'
            }
            role="status"
          >
            {words(carried.result)}
          </p>
          {giver && (
            <p className="line-inspector-none">
              Given by{' '}
              <button
                type="button"
                className="line-inspector-name"
                onClick={() => {
                  desk.go(giver.id);
                }}
              >
                {giver.name.replace('/', '.')}
              </button>
            </p>
          )}
          {carried.hand && (
            <button
              type="button"
              className="line-inspector-button"
              title="The label was written by hand: show the value carried again"
              onClick={() => {
                void desk.set([{ key: brick, change: { text: '' } }]);
              }}
            >
              Show the value on the arrow
            </button>
          )}
        </section>
      )}
      {carried && carried.inputs.length > 0 && !simplified && (
        <section className="line-inspector-section" aria-label="Of this arrow">
          <h3>Of this arrow</h3>
          {carried.inputs.map(({ line: id, source, input }) => {
            const known = line(id);

            return (
              <TypedField
                key={`${String(source)}-${input ?? ''}`}
                label={known ? own(known) : '?'}
                value={input ?? ''}
                empties
                placeholder={known ? inputOf(known) : undefined}
                tip="Empty: the block's own value"
                set={(typed) => {
                  void desk.set([
                    { key: brick, change: { inputs: { [source]: typed === '' ? null : typed } } },
                  ]);
                }}
              />
            );
          })}
        </section>
      )}
      {(choices.length > 0 || label) && (
        <section className="line-inspector-section" aria-label="Label">
          <TypedField
            key={`label-${formula}`}
            label="Shows"
            value={formula}
            choices={choices}
            empties={label !== undefined}
            placeholder="= a formula"
            tip="A formula whose result the arrow shows: = Cables"
            set={(typed) => {
              const text = typed.replace(/^=\s*/u, '');
              void desk.set([
                { key: brick, change: text === '' ? { text: '' } : { input: `= ${text}` } },
              ]);
            }}
          />
        </section>
      )}
    </>
  );
}
