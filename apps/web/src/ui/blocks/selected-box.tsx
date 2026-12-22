// What stands beside a box selected alone (docs/specs/formulas-for-people.md, items 47 and 50): "+ Title" over one
// that has none, where its title is typed at once, and under a value the slider that everything reading it
// follows as it is dragged, or under a plot those of the values it reads (docs/specs/plots-and-algebra.md, item 13);
// under a list or a function, what can be done next (docs/specs/plots-and-algebra.md,
// item 37). Placed by the layer (block-layer.tsx), in the board's own pixels.
import { useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { withLocal, withPoints } from '../../api/typed-numbers.js';
import type { Variable } from '../../api/variables.js';
import type { BlockDesk } from '../../board/blocks.js';
import { trialsOf } from '../../board/block-trials.js';
import { entitle } from '../../board/box-titles.js';
import { nameOf } from '../../board/lines.js';
import { nextSteps, takeStep } from '../../board/next-steps.js';
import { slidersOf } from '../../board/plot-sliders.js';
import { sliderEnds, steady, stepOf, type SliderEnds } from '../../board/slider-ends.js';
import { boardVariables } from '../../board/variables.js';

const subscribeLines = (listener: () => void): (() => void) => boardVariables.subscribe(listener);

/**
 * SelectedBox
 *
 * Args:    desk: the board's blocks; brick: the key of the box selected alone; namesHere: the names a formula may read
 *          on this page, asked for at a press only
 * Returns: its "+ Title", its slider or those of its plot, and its next steps, those it has
 */
export function SelectedBox({
  desk,
  brick,
  namesHere,
}: {
  desk: BlockDesk;
  brick: string;
  namesHere: () => ReadonlyMap<string, Variable>;
}): ReactElement {
  useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const line = desk.of(brick)?.line;
  const moved = slidersOf(line, boardVariables.all());

  const steps = nextSteps(line);

  return (
    <>
      {desk.titleIn(brick) === '' && (
        <div className="block-beside" data-brick={brick} data-place="title">
          <AddTitle desk={desk} brick={brick} />
        </div>
      )}
      {moved.length > 0 && (
        <div
          className="block-beside"
          data-brick={brick}
          data-place="slider"
          data-of={moved[0] === line ? undefined : 'plot'}
        >
          {moved.map((given) => (
            <ValueSlider
              key={given.id}
              desk={desk}
              line={given}
              {...(given === line ? {} : { name: nameOf(given) })}
            />
          ))}
        </div>
      )}
      {steps.length > 0 && (
        <div className="block-beside" data-brick={brick} data-place="next">
          <div className="block-next" role="toolbar" aria-label="Next steps">
            {steps.map((step) => (
              <button
                key={step.label}
                type="button"
                title={step.note}
                onClick={() => {
                  takeStep(desk, brick, step, namesHere());
                }}
              >
                {step.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// "+ Title", then the field it becomes
function AddTitle({ desk, brick }: { desk: BlockDesk; brick: string }): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  // Enter keeps it, then the field goes, which keeps it too: once
  const done = useRef(false);

  if (typed === undefined) {
    return (
      <button
        type="button"
        className="block-add-title"
        title="Give it a title: formulas read it by that name"
        onClick={() => {
          done.current = false;
          setTyped('');
        }}
      >
        + Title
      </button>
    );
  }

  const keep = (kept: boolean): void => {
    if (done.current) {
      return;
    }

    done.current = true;
    setTyped(undefined);

    if (kept && typed.trim() !== '') {
      entitle(desk, brick, typed);
    }
  };

  return (
    <input
      className="block-title-field"
      aria-label="Title"
      value={typed}
      spellCheck={false}
      autoFocus
      onChange={(event) => {
        setTyped(event.target.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          keep(event.key === 'Enter');
        }
      }}
      onBlur={() => {
        keep(true);
      }}
    />
  );
}

// The ends typed for a value, kept while the page is open
const typedEnds = new Map<number, SliderEnds>();

function ValueSlider({
  desk,
  line,
  name,
}: {
  desk: BlockDesk;
  line: Variable;
  name?: string;
}): ReactElement {
  const number = line.number ?? 0;
  const [kept, setEnds] = useState(() => typedEnds.get(line.id) ?? sliderEnds(number));
  const [at, setAt] = useState<number | undefined>(undefined);
  // Changed past its ends by another way than the slider: they go with it
  const ends =
    at === undefined && (number < kept.from || number > kept.to) ? sliderEnds(number) : kept;
  const moved = useRef<number | undefined>(undefined);
  const saves = useRef(0);
  const given = (value: number): string =>
    line.unit ? `${steady(value)} ${line.unit}` : steady(value);

  const release = (): void => {
    if (moved.current !== undefined) {
      const last = (saves.current += 1);
      const { current: value } = moved;
      moved.current = undefined;
      // The slider stays there until it is saved: a key pressed meanwhile goes on from it
      void trialsOf(desk)
        .give(line, given(value), true)
        .finally(() => {
          if (saves.current === last && moved.current === undefined) {
            setAt(undefined);
          }
        });
    }
  };

  const setEnd = (which: 'from' | 'to', typed: string): void => {
    const value = Number(withPoints(typed, true).replace(/\s/gu, ''));
    const next = { ...ends, [which]: value };

    if (typed.trim() !== '' && Number.isFinite(value) && next.from < next.to) {
      const set = { ...next, step: stepOf(next.to - next.from, number) };
      typedEnds.set(line.id, set);
      setEnds(set);
    }
  };

  return (
    <div
      className="block-slider"
      role="group"
      aria-label={name === undefined ? 'Slider' : `Slider of ${name}`}
    >
      {name !== undefined && (
        <span className="block-slider-name" title={name}>
          {name} = {withLocal(given(at ?? number))}
        </span>
      )}
      <End
        key={`from-${String(ends.from)}`}
        label="From"
        value={ends.from}
        set={(typed) => {
          setEnd('from', typed);
        }}
      />
      <input
        type="range"
        aria-label="Value"
        min={ends.from}
        max={ends.to}
        step={ends.step}
        value={at ?? number}
        onChange={(event) => {
          const value = Number(event.target.value);
          moved.current = value;
          setEnds(ends);
          setAt(value);
          void trialsOf(desk).give(line, given(value), false);
        }}
        onPointerUp={release}
        onKeyUp={release}
        onBlur={release}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
      />
      <End
        key={`to-${String(ends.to)}`}
        label="To"
        value={ends.to}
        set={(typed) => {
          setEnd('to', typed);
        }}
      />
    </div>
  );
}

// An end of the slider, typed over
function End({
  label,
  value,
  set,
}: {
  label: string;
  value: number;
  set: (typed: string) => void;
}): ReactElement {
  const shown = withLocal(steady(value));
  const [typed, setTyped] = useState(shown);

  return (
    <input
      className="block-slider-end"
      aria-label={label}
      value={typed}
      onChange={(event) => {
        setTyped(event.target.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        // One that is no end is left as it was
        setTyped(shown);
        set(typed);
      }}
    />
  );
}
