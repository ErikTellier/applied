// The formula of the block selected, in the inspector (docs/specs/formulas.md, items 19, 21, 22 and 24):
// its name, its value or formula, what it gives, the parts the block shows, the slider of a value given,
// what it reads and what reads it. On an object that is no such block: a value of the project to show in
// it, and a test to watch it. Of a copy of a calculation and of an arrow: copy-section.tsx. A project without
// a line shows nothing here.
import { useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { SHOWN_FORMULA, SHOWN_NAME, SHOWN_RESULT } from '../../api/blocks.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { LineBlock, Variable } from '../../api/variables.js';
import type { BlockDesk } from '../../board/blocks.js';
import { mayBeConstant } from '../../board/block-pointing.js';
import { trialsOf } from '../../board/block-trials.js';
import { entitle } from '../../board/box-titles.js';
import { namesOn } from '../../board/formula-names.js';
import { isArrowKey } from '../../board/arrows.js';
import { boardArrows, boardSections, fieldOf, nameOf } from '../../board/lines.js';
import { boardVariables } from '../../board/variables.js';
import { Switch } from '../inspector/controls.js';
import { useSimplified } from '../shell/mode.js';
import { FindValue } from '../variables-page/find-value.js';
import { byId } from '../variables-page/line-deps.js';
import {
  DependsOn,
  kindWords,
  Result,
  ShownAs,
  ShownIn,
  UsedBy,
} from '../variables-page/line-inspector.js';
import { Tolerance } from '../variables-page/line-marks.js';
import { choicesOf, type Choice } from '../variables-page/proposals.js';
import { More } from '../variables-page/more.js';
import { TryRange } from '../variables-page/try-range.js';
import { TypedField } from '../variables-page/typed-field.js';
import { AmongSection } from './among-section.js';
import { ArrowSection, CopySection } from './copy-section.js';
import '../variables-page/line-inspector.css';
import '../variables-page/variables-page.css';
import './blocks.css';

/**
 * FormulaSectionProps
 *
 * Usage:  desk: the board's blocks; page: the page shown's id; pages: the project's; onUses: opens a page
 * with the objects that follow a line selected.
 */
export interface FormulaSectionProps {
  desk: BlockDesk;
  page: number;
  pages: readonly NotebookPage[];
  onUses: Parameters<typeof UsedBy>[0]['onSelectUses'];
}

const subscribeLines = (listener: () => void): (() => void) => boardVariables.subscribe(listener);

/**
 * FormulaSection
 *
 * Args:    props: FormulaSectionProps
 * Returns: the section of the object selected alone, nothing when the project has no line
 */
export function FormulaSection(props: FormulaSectionProps): ReactElement | null {
  const { desk, page, pages } = props;
  const lines = useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const sections = useSyncExternalStore(boardSections.subscribe, boardSections.get);
  const arrows = useSyncExternalStore(boardArrows.subscribe, boardArrows.get);
  const names = useMemo(
    () => namesOn(page, lines, pages, sections),
    [lines, page, pages, sections],
  );
  const choices = useMemo(() => choicesOf(names, page, pages), [names, page, pages]);
  const key = desk.selected();

  if (key === undefined) {
    return null;
  }

  // An object just drawn changes of key once it is baked: its fields follow its id, so that what is
  // being typed in one is not lost at that moment
  const same = String(desk.idOf(key) ?? key);

  // Any box may have a title, read by a formula or not (docs/specs/formulas-for-people.md, item 47)
  const title = desk.titleIn(key);
  const titleField = title !== undefined && (
    <section className="line-inspector-section" aria-label="Title">
      <TypedField
        key={`title-${same}-${title}`}
        label="Title"
        value={title}
        empties
        placeholder="None"
        tip="What formulas read it by"
        set={(text) => {
          entitle(desk, key, text);
        }}
      />
    </section>
  );

  if (names.size === 0) {
    return title === undefined ? null : (
      <div className="formula-section" aria-label="Formula" role="group">
        {titleField}
      </div>
    );
  }

  const own = { desk, brick: key, lines, names, choices };

  if (isArrowKey(key)) {
    return (
      <div key={same} className="formula-section" aria-label="Formula" role="group">
        <ArrowSection {...own} carried={boardArrows.byId(desk.idOf(key))} />
      </div>
    );
  }

  const copy = desk.copyOf(key);

  if (copy) {
    return (
      <div key={same} className="formula-section" aria-label="Formula" role="group">
        <CopySection
          {...own}
          copy={copy}
          sections={sections}
          arrows={arrows}
          ends={desk.ends}
          titleOf={desk.titleOf}
        />
      </div>
    );
  }

  const shown = desk.of(key);
  const { watched, follows } = followsOf({ ...props, brick: key, lines, names, line: shown?.line });

  return (
    <div className="formula-section" aria-label="Formula" role="group">
      {titleField}
      <AmongSection desk={desk} brick={key} lines={lines} />
      {watched && follows}
      {shown ? (
        <Shown
          key={`${same}-${String(shown.line.id)}`}
          {...props}
          brick={key}
          line={shown.line}
          block={shown.block}
          lines={lines}
          names={names}
          choices={choices}
          follows={watched ? null : follows}
        />
      ) : (
        !watched && <More>{follows}</More>
      )}
    </div>
  );
}

// What the two parts are given: the brick's key, the project's lines and the names they have here
interface PartProps extends FormulaSectionProps {
  brick: string;
  lines: readonly Variable[];
  names: ReadonlyMap<string, Variable>;
  choices: readonly Choice[];
}

// The line a block shows: what it is, what it gives, what shows, what it reads
function Shown({
  desk,
  pages,
  onUses,
  brick,
  line,
  block,
  lines,
  names,
  choices: all,
  follows,
}: PartProps & { line: Variable; block: LineBlock; follows: ReactNode }): ReactElement {
  // All but itself: a formula that reads its own line never ends
  const choices = useMemo(
    () => all.filter(({ name }) => names.get(name)?.id !== line.id),
    [all, line.id, names],
  );
  const simplified = useSimplified();
  const known = useMemo(() => byId(lines), [lines]);
  const name = (id: number): string => {
    const one = known.get(id);
    return one ? nameOf(one) : '?';
  };
  const calculated = line.formula !== undefined;
  const go = (id: number): void => {
    desk.go(id);
  };
  const part =
    (bit: number) =>
    (on: boolean): void => {
      const shown = on ? block.shown | bit : block.shown & ~bit;

      // A block that shows nothing could not be found again: one part always stays
      if (shown !== 0) {
        void desk.set([{ key: brick, change: { shown } }]);
      }
    };
  const tolerance = line.kind === 'number' && !calculated && (
    <Tolerance
      line={line}
      onSet={(given) => {
        desk.change({ id: line.id, tolerance: given });
      }}
    />
  );

  // What has no value shows its formula alone (docs/specs/formulas-for-people.md, item 31)
  const onlyWritten = (
    <Switch
      label="Only written"
      value={line.written === true}
      set={(on) => {
        desk.writeOnly(brick, on);
      }}
    />
  );

  return (
    <>
      <section className="line-inspector-section" aria-label={kindWords(line)}>
        <h3>{kindWords(line)}</h3>
        <TypedField
          key={`input-${fieldOf(line)}`}
          label={calculated ? 'Formula' : 'Value'}
          value={fieldOf(line)}
          choices={choices}
          set={(input) => {
            void desk.set([{ key: brick, change: { input } }], { fill: true });
          }}
        />
        {calculated && <Result result={line.result} name={name} onGo={go} form={line.form} />}
        {line.result?.exact !== undefined && (
          <ShownAs
            form={line.form ?? 'both'}
            onForm={(form) => {
              void desk.set([{ key: brick, change: { form } }]);
            }}
          />
        )}
        {line.written === true && onlyWritten}
        {calculated && (line.result?.units === true || line.loose === true) && (
          <button
            type="button"
            className="line-inspector-loose"
            onClick={() => {
              void desk.set([{ key: brick, change: { loose: line.loose !== true } }]);
            }}
          >
            {line.loose === true ? 'Without units ✕' : 'Calculate without units'}
          </button>
        )}
        {calculated &&
          line.kind === 'number' &&
          line.written !== true &&
          line.result?.answer === undefined && (
            <ShownIn
              key={`unit-${line.unit ?? ''}`}
              unit={line.unit}
              natural={line.result?.unit}
              onUnit={(unit) => {
                void desk.set([{ key: brick, change: { unit } }]);
              }}
            />
          )}
      </section>
      {mayBeConstant(desk, brick) && (
        <section className="line-inspector-section" aria-label="Place">
          <button
            type="button"
            className="line-inspector-loose"
            title="Kept on the variables page, for the whole project: this box goes on showing it"
            onClick={() => {
              void desk.makeConstant([brick]);
            }}
          >
            Make it a constant
          </button>
        </section>
      )}
      {/* What is used shows by itself; the rest waits under More (docs/specs/formulas-for-people.md, item 52) */}
      {line.tolerance !== undefined && tolerance}
      <More>
        {follows}
        {block.plain !== true && (
          <section className="line-inspector-section" aria-label="Shown in the block">
            <h3>Shown in the block</h3>
            {calculated && line.written !== true && onlyWritten}
            {desk.titleIn(brick) !== '' && (
              <Switch
                label="Title"
                value={(block.shown & SHOWN_NAME) !== 0}
                set={part(SHOWN_NAME)}
              />
            )}
            {calculated && line.written !== true && (
              <Switch
                label="Formula"
                value={(block.shown & SHOWN_FORMULA) !== 0}
                set={part(SHOWN_FORMULA)}
              />
            )}
            {line.written !== true && (
              <Switch
                label={calculated ? 'Result' : 'Value'}
                value={(block.shown & SHOWN_RESULT) !== 0}
                set={part(SHOWN_RESULT)}
              />
            )}
          </section>
        )}
        {line.tolerance === undefined && tolerance}
        {!simplified && line.kind === 'number' && calculated && line.written !== true && (
          <FindValue
            line={line}
            known={known}
            onUse={(id, input) => {
              const changed = boardVariables.byId(id);

              if (changed) {
                void trialsOf(desk).give(changed, input, true);
              }
            }}
          />
        )}
        {(line.kind === 'number' || line.kind === 'test') && (
          <TryRange
            line={line}
            lines={known}
            all={lines}
            onSet={(id, input, final) => {
              const changed = boardVariables.byId(id);

              if (changed) {
                void trialsOf(desk).give(changed, input, final);
              }
            }}
          />
        )}
        {calculated && <DependsOn line={line} known={known} name={name} onGo={go} />}
        <UsedBy
          line={line}
          lines={lines}
          pages={pages}
          name={name}
          onGo={go}
          onSelectUses={onUses}
        />
      </More>
    </>
  );
}

// What an object follows, and whether a test watches it: one that is used shows by itself
function followsOf(props: Parameters<typeof Follows>[0]): {
  watched: boolean;
  follows: ReactElement;
} {
  return { watched: watchingOf(props) !== undefined, follows: <Follows {...props} /> };
}

// The test that watches an object
function watchingOf({
  desk,
  brick,
  lines,
}: Pick<PartProps, 'desk' | 'brick' | 'lines'>): Variable | undefined {
  const id = desk.idOf(brick);
  return lines.find(({ watches }) => id !== undefined && (watches?.includes(id) ?? false));
}

// A line of the project shown in the object, and a test that watches it
function Follows({
  desk,
  brick,
  line,
  lines,
  names,
}: Omit<PartProps, 'choices'> & { line: Variable | undefined }): ReactElement {
  const watching = watchingOf({ desk, brick, lines });
  // A value without a title is chosen by pointing at it, not in a list
  const entries = [...names]
    .filter(([, one]) => one.title !== '' || one.id === line?.id)
    .map(([name, one]) => [one.title === undefined ? name : nameOf(one), one] as const);
  const tests = entries.filter(([, { kind }]) => kind === 'test');

  return (
    <section className="line-inspector-section" aria-label="Follows">
      <label className="formula-field">
        <span>Shows</span>
        <select
          aria-label="Show a value"
          title="Show a value, a formula or a test of the project in this object"
          value={line?.id ?? ''}
          onChange={(event) => {
            const show = Number(event.target.value);
            void desk.set([
              { key: brick, change: show === 0 ? { off: true, text: '' } : { show } },
            ]);
          }}
        >
          <option value="">Nothing</option>
          {entries.map(([name, { id: one }]) => (
            <option key={one} value={one}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {tests.length > 0 && (
        <label className="formula-field">
          <span>Watched</span>
          <select
            aria-label="Watched by a test"
            title="Outlined in red while this test is false"
            value={watching?.id ?? ''}
            onChange={(event) => {
              const watch = Number(event.target.value);
              void desk.set([{ key: brick, change: { watch: watch === 0 ? null : watch } }]);
            }}
          >
            <option value="">By no test</option>
            {tests.map(([name, { id: one }]) => (
              <option key={one} value={one}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
