// "Find a value" (docs/specs/formulas.md, item 35), in a formula's inspector, in Advanced: "I want gain to be
// 0.7, by changing C". It gives every value that does, or says there is none in the range searched, which
// may be changed; for a resistance, a capacitance or an inductance, the nearest part sold too, with what it
// gives. Nothing is changed until one is used. The server looks for them, with the engine that calculates
// the page.
import { useRef, useState, type ReactElement } from 'react';
import { findValue, type Found, type FoundValues } from '../../api/lines.js';
import type { Variable } from '../../api/variables.js';
import { inputOf } from '../../board/lines.js';
import { dependsOn } from './line-deps.js';

/**
 * FindValue
 *
 * Args:    line: a formula that gives a number; known: the project's lines by id; onUse: a value found
 *          taken, the line it is for and what its cell is given
 * Returns: the question and what was found
 */
export function FindValue({
  line,
  known,
  onUse,
}: {
  line: Variable;
  known: ReadonlyMap<number, Variable>;
  onUse: (id: number, input: string) => void;
}): ReactElement | null {
  const depends = dependsOn(line, known);
  const given = [
    ...new Set([
      ...depends.direct.flatMap((one) => (one.given ? [one.id] : [])),
      ...depends.through.flatMap((one) => one.given),
    ]),
  ].flatMap((id) => {
    const one = known.get(id);
    return one?.kind === 'number' && one.formula === undefined ? [one] : [];
  });
  const [goal, setGoal] = useState('');
  const [by, setBy] = useState(given[0]?.id);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [answer, setAnswer] = useState<
    { of: string; found: FoundValues | { refused: string } } | undefined
  >(undefined);
  const asked = useRef(0);
  const changed = given.find(({ id }) => id === by) ?? given[0];
  const name = line.line ?? line.name;

  // What was found is of the values as they were, and of the one changed: gone once one is another
  const of = `${String(changed?.id)} ${String(line.result?.value ?? line.result?.text)}`;
  const found = answer?.of === of ? answer.found : undefined;

  if (!changed) {
    return null;
  }

  const unit = changed.unit ?? '';
  const ask = (): void => {
    if (goal.trim() === '') {
      return;
    }

    const turn = ++asked.current;
    const end = (text: string): number | undefined => {
      const value = Number(text.trim().replace(',', '.'));
      return text.trim() === '' || Number.isNaN(value) ? undefined : value;
    };
    findValue(line.id, goal.trim(), changed.id, end(from), end(to)).then(
      (values) => {
        if (turn === asked.current) {
          setAnswer({ of, found: values });
        }
      },
      (error: unknown) => {
        if (turn === asked.current) {
          setAnswer({
            of,
            found: {
              refused: error instanceof Error ? error.message : 'It could not be looked for.',
            },
          });
        }
      },
    );
  };
  const use = (one: Found, part: boolean): ReactElement => (
    <button
      type="button"
      className="line-inspector-button"
      data-part={part}
      title={`${changed.line ?? changed.name} becomes ${one.text}`}
      onClick={() => {
        onUse(changed.id, one.input);
      }}
    >
      Use {one.text}
    </button>
  );

  return (
    <section className="line-inspector-section" aria-label="Find a value">
      <h3>Find a value</h3>
      <form
        className="find-value"
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <label className="formula-field">
          <span>
            I want <strong>{name}</strong> to be
          </span>
          <input
            aria-label={`What ${name} is to be`}
            value={goal}
            placeholder={line.result?.unit ? `12 ${line.result.unit}` : '0.7'}
            onChange={(event) => {
              setGoal(event.target.value);
            }}
          />
        </label>
        <label className="formula-field">
          <span>by changing</span>
          <select
            aria-label="The value changed"
            value={changed.id}
            onChange={(event) => {
              setBy(Number(event.target.value));
            }}
          >
            {given.map((one) => (
              <option key={one.id} value={one.id}>
                {one.line ?? one.name}
              </option>
            ))}
          </select>
        </label>
        <div className="formula-field find-range">
          <span>{unit ? `from, to, in ${unit}` : 'from, to'}</span>
          <span>
            <input
              aria-label="The least value tried"
              value={from}
              placeholder="auto"
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            />
            <input
              aria-label="The most"
              value={to}
              placeholder="auto"
              onChange={(event) => {
                setTo(event.target.value);
              }}
            />
          </span>
        </div>
        <button type="submit" className="line-inspector-button" disabled={goal.trim() === ''}>
          Find
        </button>
      </form>
      <div role="status" className="find-found">
        {found !== undefined && 'refused' in found && (
          <p className="line-inspector-error">{found.refused}</p>
        )}
        {found !== undefined && 'solutions' in found && (
          <>
            {found.solutions.length === 0 && (
              <p className="line-inspector-none">
                No value of {changed.line ?? changed.name} from {found.from} to {found.to} gives it.
              </p>
            )}
            {found.solutions.map((one) => (
              <div key={one.input} className="find-solution">
                <p className="line-inspector-result">
                  {changed.line ?? changed.name} = {one.text}
                </p>
                {one.nearest && (
                  <p>
                    Nearest part sold: <strong>{one.nearest.text}</strong>, which gives{' '}
                    {one.nearest.gives.text ?? one.nearest.gives.error}
                  </p>
                )}
                <div className="find-uses">
                  {one.nearest && use(one.nearest, true)}
                  {use(one, false)}
                </div>
              </div>
            ))}
            <p className="line-inspector-none">
              Now {inputOf(changed)}, {name} {found.now.text ?? found.now.error}. Searched from{' '}
              {found.from} to {found.to}.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
