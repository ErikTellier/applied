// The inspector of a variables page's line (docs/specs/variables-pages.md, items 7 to 9 and 11): its
// formula and result, "Try a range" (on a formula, the curve against a value it depends on; on a
// value given, what follows it; on a test, its cases over the range; with the slider), a test over
// a range as a grid of its cases, "Depends on" and "Used by", whose objects open their page with
// them selected, whichever page they are on. The page (variables-page.tsx)
// gives it the line selected and what it needs to go to a name or change a value; the curve is asked
// of the server, whose engine calculates the page, so that the two cannot disagree.
import { rangeWords } from '../../api/line-lookups.js';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { fetchLineUses, type LineUses, type PageObjects } from '../../api/line-lookups.js';
import { resultWords, waiting, type ResultForm, type VariableSection } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Variable, VariableChange } from '../../api/variables.js';
import { Switch } from '../inspector/controls.js';
import { useSimplified } from '../shell/mode.js';
import { CaseGrid } from './case-grid.js';
import { FindValue } from './find-value.js';
import { byId, dependsOn, formulaParts, readersOf } from './line-deps.js';
import { More } from './more.js';
import { CalculationMarks, Copies, Tolerance } from './line-marks.js';
import { TryRange } from './try-range.js';
import './line-inspector.css';
import { inputOf, nameOf } from '../../board/lines.js';

/**
 * LineInspectorProps
 *
 * Usage:  line: the line selected; lines: every variable of the project (with their results);
 * sections and pages: to name where a line is; onGo: selects a line, opening its page when it is on
 * another; onSet: a value given changed by the slider, `final` false while it is dragged (a trial,
 * nothing written) and true on release (one step of the history); onUnit: the unit a formula's
 * result is shown in, chosen ("N·m" for a moment, which the engine would show in J), null to let
 * the engine choose; onChange: its tolerance or its marks in a calculation; onSelectUses: opens a page and selects there the objects that follow a line
 * (its entry of "Used by", with their box); onPut: the line put on a whiteboard, left out for one that stays.
 */
export interface LineInspectorProps {
  line: Variable;
  lines: readonly Variable[];
  sections: readonly VariableSection[];
  pages: readonly NotebookPage[];
  onGo: (id: number) => void;
  onSet: (id: number, input: string, final: boolean) => void;
  onUnit?: (id: number, unit: string | null) => void;
  onChange?: (change: VariableChange) => void;
  onSelectUses: (uses: PageObjects) => void;
  onPut?: (() => void) | undefined;
}

/**
 * LineInspector
 *
 * Args:    props: LineInspectorProps
 * Returns: the inspector of the line selected
 */
export function LineInspector({
  line,
  lines,
  sections,
  pages,
  onGo,
  onSet,
  onUnit,
  onChange,
  onSelectUses,
  onPut,
}: LineInspectorProps): ReactElement {
  const simplified = useSimplified();
  const known = useMemo(() => byId(lines), [lines]);
  const name = (id: number): string => {
    const one = known.get(id);
    return one ? nameOf(one) : '?';
  };
  const section = sections.find((candidate) => candidate.id === line.section);
  const result = line.result;
  const calculated = line.formula !== undefined;
  const tolerance = onChange && line.kind === 'number' && !calculated && (
    <Tolerance
      line={line}
      onSet={(given) => {
        onChange({ id: line.id, tolerance: given });
      }}
    />
  );

  const onlyWritten = onChange && calculated && (
    <Switch
      label="Only written"
      value={line.written === true}
      set={(written) => {
        onChange({ id: line.id, written });
      }}
    />
  );

  return (
    <aside className="line-inspector" aria-label="Line">
      <header className="line-inspector-head">
        <h2>{nameOf(line)}</h2>
        <span>{kindWords(line)}</span>
      </header>
      {section?.title && <p className="line-inspector-place">{section.title}</p>}

      {calculated && (
        <section className="line-inspector-section" aria-label="Formula">
          <h3>Formula</h3>
          <p className="line-inspector-formula">
            {formulaParts(line, known).map(({ text, id }, at) =>
              id === undefined ? (
                <span key={at}>{text}</span>
              ) : (
                <button
                  key={at}
                  type="button"
                  className="line-inspector-name"
                  title={`Go to ${name(id)}`}
                  onClick={() => {
                    onGo(id);
                  }}
                >
                  {text}
                </button>
              ),
            )}
          </p>
          <Result result={result} name={name} onGo={onGo} form={line.form} />
          {line.written === true && onlyWritten}
          {onChange && (result?.units === true || line.loose === true) && (
            <button
              type="button"
              className="line-inspector-loose"
              onClick={() => {
                onChange({ id: line.id, loose: line.loose !== true });
              }}
            >
              {line.loose === true ? 'Without units ✕' : 'Calculate without units'}
            </button>
          )}
          {onChange && result?.exact !== undefined && (
            <ShownAs
              form={line.form ?? 'both'}
              onForm={(form) => {
                onChange({ id: line.id, form });
              }}
            />
          )}
          {line.kind === 'number' &&
            line.written !== true &&
            result?.answer === undefined &&
            onUnit && (
              <ShownIn
                key={`${String(line.id)}-${line.unit ?? ''}`}
                unit={line.unit}
                natural={result?.unit}
                onUnit={(unit) => {
                  onUnit(line.id, unit);
                }}
              />
            )}
        </section>
      )}

      {line.kind === 'number' && !calculated && (
        <section className="line-inspector-section" aria-label="Value">
          <p className="line-inspector-result">{inputOf(line)}</p>
        </section>
      )}

      {onPut && (
        <section className="line-inspector-section" aria-label="Place">
          <button
            type="button"
            className="line-inspector-loose"
            title="A box that shows it, on the last whiteboard shown. It stays on this page"
            onClick={onPut}
          >
            Put on the whiteboard
          </button>
        </section>
      )}

      {/* What is used shows by itself; the rest waits under More (docs/specs/formulas-for-people.md, item 52) */}
      {line.tolerance !== undefined && tolerance}
      {onChange && section?.calculation && <CalculationMarks line={line} onChange={onChange} />}
      {section?.calculation && sections.some(({ copyOf }) => copyOf === section.id) && (
        <Copies of={section} lines={lines} sections={sections} pages={pages} onGo={onGo} />
      )}
      {line.kind === 'test' && result?.cases !== undefined && <CaseGrid result={result} />}

      <More>
        {line.written !== true && onlyWritten && (
          <section className="line-inspector-section" aria-label="Kind">
            {onlyWritten}
          </section>
        )}
        {line.tolerance === undefined && tolerance}

        {!simplified && line.kind === 'number' && calculated && line.written !== true && (
          <FindValue
            key={`find-${String(line.id)}`}
            line={line}
            known={known}
            onUse={(id, input) => {
              onSet(id, input, true);
            }}
          />
        )}

        {(line.kind === 'number' || line.kind === 'test') && (
          <TryRange line={line} lines={known} all={lines} onSet={onSet} />
        )}

        {calculated && <DependsOn line={line} known={known} name={name} onGo={onGo} />}

        <UsedBy
          line={line}
          lines={lines}
          pages={pages}
          name={name}
          onGo={onGo}
          onSelectUses={onSelectUses}
        />
      </More>
    </aside>
  );
}

// What a line is, in a word under its name
export function kindWords(line: Variable): string {
  switch (line.kind) {
    case 'colour':
      return 'Colour';
    case 'textStyle':
      return 'Text style';
    case 'test':
      return 'Test';
    case 'number':
      return line.formula === undefined ? 'Value' : 'Formula';
  }
}

// The unit a formula's result is shown in: the engine names it from its dimensions alone, so a
// moment (N·m) comes out in J, an energy's; typed here, it is kept with the line. Empty gives the
// choice back to the engine.
export function ShownIn({
  unit,
  natural,
  onUnit,
}: {
  unit: string | undefined;
  natural: string | undefined;
  onUnit: (unit: string | null) => void;
}): ReactElement {
  const [text, setText] = useState(unit ?? '');

  const keep = (): void => {
    const typed = text.trim();

    if (typed !== (unit ?? '')) {
      onUnit(typed === '' ? null : typed);
    }
  };

  return (
    <label className="line-inspector-unit">
      <span>Shown in</span>
      <input
        value={text}
        placeholder={natural ?? ''}
        aria-label="Shown in"
        title="The unit of the result, N·m for a moment; empty: chosen for you"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();

          if (event.key === 'Enter') {
            keep();
          } else if (event.key === 'Escape') {
            setText(unit ?? '');
          }
        }}
        onBlur={keep}
      />
    </label>
  );
}

const FORMS: readonly { form: ResultForm; label: string }[] = [
  { form: 'both', label: 'Both' },
  { form: 'exact', label: 'Exact' },
  { form: 'decimal', label: 'Decimal' },
];

// How a number known exactly is shown, 2√2 or 2.828 (docs/specs/plots-and-algebra.md, item 26)
export function ShownAs({
  form,
  onForm,
}: {
  form: ResultForm;
  onForm: (form: ResultForm) => void;
}): ReactElement {
  return (
    <div className="line-inspector-forms" role="radiogroup" aria-label="Shown as">
      {FORMS.map((one) => (
        <button
          key={one.form}
          type="button"
          role="radio"
          aria-checked={one.form === form}
          onClick={() => {
            onForm(one.form);
          }}
        >
          {one.label}
        </button>
      ))}
    </div>
  );
}

// A result, bold; a test's True or False said in words; an error's words, its line to go to
export function Result({
  result,
  name,
  onGo,
  form,
}: {
  result: Variable['result'];
  form?: ResultForm | undefined;
  name: (id: number) => string;
  onGo: (id: number) => void;
}): ReactElement | null {
  if (!result) {
    return null;
  }

  if (result.written) {
    return null;
  }

  if (result.error !== undefined) {
    const waits = result.waits;

    return (
      <p className={waiting(result) ? 'line-inspector-none' : 'line-inspector-error'} role="status">
        {result.error}
        {waits !== undefined && (
          <>
            {' '}
            <button
              type="button"
              className="line-inspector-name"
              onClick={() => {
                onGo(waits);
              }}
            >
              Go to {name(waits)}
            </button>
          </>
        )}
      </p>
    );
  }

  const range = rangeWords(result);

  return (
    <>
      <p
        className="line-inspector-result"
        data-test={result.test === undefined ? undefined : String(result.test)}
        data-verdict={result.verdict}
      >
        {resultWords(result, form)}
      </p>
      {result.calculated === true && (
        <p className="line-inspector-none">No closed form found: calculated by numbers.</p>
      )}
      {range && <p className="line-inspector-none">{range}, with the tolerances</p>}
      {/* A test with tolerances: what its answer says, and no more (docs/specs/formulas.md, item 37) */}
      {result.verdict === 'holds' && (
        <p className="line-inspector-none">It holds in every case of the tolerances.</p>
      )}
      {result.verdict === 'fails' && (
        <p className="line-inspector-none">It fails for {result.worst?.join(', ')}.</p>
      )}
      {result.verdict === 'unsure' && (
        <p className="line-inspector-none">
          No case that fails was found, and it could not be shown to hold in all.
        </p>
      )}
    </>
  );
}

// "Depends on": each line read, given or a formula, and the values reached through each formula
export function DependsOn({
  line,
  known,
  name,
  onGo,
}: {
  line: Variable;
  known: ReadonlyMap<number, Variable>;
  name: (id: number) => string;
  onGo: (id: number) => void;
}): ReactElement | null {
  const depends = dependsOn(line, known);

  if (depends.direct.length === 0) {
    return null;
  }

  return (
    <section className="line-inspector-section" aria-label="Depends on">
      <h3>Depends on</h3>
      <ul className="line-inspector-rows">
        {depends.direct.map(({ id, given }) => (
          <li key={id}>
            <NameButton id={id} name={name} onGo={onGo} />
            <span>{given ? 'given' : 'formula'}</span>
          </li>
        ))}
        {depends.through.map(({ via, given }) => (
          <li key={`through-${String(via)}`}>
            <span className="line-inspector-names">
              {given.map((id, at) => (
                <span key={id}>
                  {at > 0 && ', '}
                  <NameButton id={id} name={name} onGo={onGo} />
                </span>
              ))}
            </span>
            <span>through {name(via)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// "Used by": the formulas that read the line, by page, and the objects that follow it, by page; a
// press on a page's objects opens that page with them selected
export function UsedBy({
  line,
  lines,
  pages,
  name,
  onGo,
  onSelectUses,
}: {
  line: Variable;
  lines: readonly Variable[];
  pages: readonly NotebookPage[];
  name: (id: number) => string;
  onGo: (id: number) => void;
  onSelectUses: (uses: PageObjects) => void;
}): ReactElement | null {
  const [uses, setUses] = useState<LineUses | undefined>(undefined);
  const readers = readersOf(line.id, lines);
  const title = (page: number | undefined): string =>
    pages.find((candidate) => candidate.id === page)?.title ?? 'Another page';

  // The objects are asked of the server: a colour's are those that paint with it
  useEffect(() => {
    let current = true;
    fetchLineUses(line.id).then(
      (answer) => {
        if (current) {
          setUses(answer);
        }
      },
      () => {
        if (current) {
          setUses(undefined);
        }
      },
    );

    return () => {
      current = false;
    };
  }, [line.id, line.number, line.rgba]);

  const objects = uses?.pages ?? [];

  return (
    <section className="line-inspector-section" aria-label="Used by">
      <h3>Used by</h3>
      {readers.length === 0 && objects.length === 0 && (
        <p className="line-inspector-none">Nothing uses it yet.</p>
      )}
      <ul className="line-inspector-rows">
        {readers.map(({ home, lines: readersHere }) => (
          <li key={`formulas-${String(home)}`}>
            <span className="line-inspector-names">
              {readersHere.map((reader, at) => (
                <span key={reader.id}>
                  {at > 0 && ', '}
                  <NameButton id={reader.id} name={name} onGo={onGo} />
                </span>
              ))}
            </span>
            <span>{home === line.home ? 'this page' : title(home)}</span>
          </li>
        ))}
        {objects.map((entry) => {
          const { page, count } = entry;

          return (
            <li key={`objects-${String(page)}`}>
              <span>{title(page)}</span>
              <button
                type="button"
                className="line-inspector-link"
                title={`Open ${title(page)} with them selected`}
                onClick={() => {
                  onSelectUses(entry);
                }}
              >
                {count === 1 ? '1 object' : `${String(count)} objects`}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// A line's name, a press going to it
function NameButton({
  id,
  name,
  onGo,
}: {
  id: number;
  name: (id: number) => string;
  onGo: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className="line-inspector-name"
      onClick={() => {
        onGo(id);
      }}
    >
      {name(id)}
    </button>
  );
}
