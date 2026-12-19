// What the blocks that calculate draw over the board (docs/specs/formulas.md, step 3): the editor of the
// one being typed, on its block, with its name, its formula, what it gives now and the names proposed;
// the outlines of the blocks it reads, each in the colour of its name; and the red outline, with a mark
// that says why, of an object watched by a test that is false. All are HTML over the canvas, placed again
// at each frame while there is any; with none, no frame is asked for.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { LineResult, VariableSection } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Variable } from '../../api/variables.js';
import { copyLines, NEW_LINE, type BlockDraft } from '../../board/blocks.js';
import type { BoardEngine } from '../../board/board-engine.js';
import { isArrowKey } from '../../board/arrows.js';
import { boardToScreen } from '../../board/camera.js';
import { inked, nameColour, namesOn } from '../../board/formula-names.js';
import { boardSections, inputOf } from '../../board/lines.js';
import { keyOf } from '../../board/live-layer.js';
import { boardVariables } from '../../board/variables.js';
import { FormulaField } from '../variables-page/formula-field.js';
import { choicesOf, type Choice } from '../variables-page/proposals.js';
import './blocks.css';

/** What the layer uses of the engine (the engine itself fits). */
export type BlockEngine = Pick<BoardEngine, 'blocks' | 'editor' | 'view' | 'viewport' | 'play'>;

/**
 * BlockLayerProps
 *
 * Usage:  engine: the board's; hidden: whether the interface is hidden; page: the page shown's id; pages:
 * the project's, whose names a formula may write ("Arm.L").
 */
export interface BlockLayerProps {
  engine: BlockEngine;
  hidden: boolean;
  page: number;
  pages: readonly NotebookPage[];
}

// The outlines drawn at most: a board of failing tests says it on enough of them
const MAX_OUTLINES = 300;
// The editor's least width, and the space kept between it and the board's edges, in CSS pixels
const EDITOR_PX = 260;
const EDGE_PX = 8;

// An outline around a brick: its colour, and why when a test is false
interface Outline {
  brick: number;
  colour?: string;
  why?: string;
}

const subscribeLines = (listener: () => void): (() => void) => boardVariables.subscribe(listener);

/**
 * BlockLayer
 *
 * Args:    props: BlockLayerProps
 * Returns: the editor open, the outlines and the marks; nothing in Play nor with the interface hidden
 */
export function BlockLayer({ engine, hidden, page, pages }: BlockLayerProps): ReactElement | null {
  const { blocks } = engine;
  const draft = useSyncExternalStore(blocks.subscribe, blocks.get);
  const lines = useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const { playing } = useSyncExternalStore(engine.play.subscribe, engine.play.get);
  const sections = useSyncExternalStore(boardSections.subscribe, boardSections.get);
  const off = hidden || playing;
  // Read once for each block opened, not at each key
  const open = draft !== undefined;
  const own = draft?.line?.id;
  const names = useMemo(
    () =>
      open
        ? namesOn(
            page,
            lines.filter((line) => line.id !== own),
            pages,
            sections,
          )
        : new Map<string, Variable>(),
    [open, own, lines, page, pages, sections],
  );
  const choices = useMemo(() => choicesOf(names, page, pages), [names, page, pages]);

  const outlines = useMemo<Outline[]>(() => {
    const failing = lines.flatMap((line) =>
      line.watches !== undefined && line.result !== undefined && line.result.test !== true
        ? line.watches.map((brick) => ({
            brick,
            why: `${line.line ?? line.name}: ${line.result?.error ?? 'False'}`,
          }))
        : [],
    );
    const typed = draft?.copy ? Object.values(draft.copy.inputs).join(' ; ') : draft?.input;
    const read =
      typed === undefined
        ? []
        : inked(typed, names).flatMap(({ line, rank }) =>
            bricksOf(line, sections).map((brick) => ({ brick, colour: nameColour(rank ?? 0) })),
          );

    return [...read, ...failing].slice(0, MAX_OUTLINES);
  }, [draft, lines, names, sections]);

  const layer = useRef<HTMLDivElement>(null);
  const busy = !off && (draft !== undefined || outlines.length > 0);

  // The page gone while a formula is typed: it is kept, ended or not
  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const keep = (): void => {
      blocks.close();
    };
    window.addEventListener('pagehide', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
    };
  }, [blocks, open]);

  useEffect(() => {
    if (!busy) {
      return undefined;
    }

    let frame = 0;
    const place = (): void => {
      for (const element of layer.current?.children ?? []) {
        if (!(element instanceof HTMLElement)) {
          continue;
        }

        const key = engine.editor.keyNow(element.dataset['brick'] ?? '');
        const fields = isArrowKey(key) ? labelOf(engine, key) : engine.editor.fieldsOf(key);

        if (!fields || fields.hidden === true) {
          element.style.display = 'none';
          continue;
        }

        const { scale } = engine.view;
        const { width, height } = engine.viewport;
        const corner = boardToScreen(engine.view, engine.viewport, fields);
        const across = fields.width * scale;
        const down = fields.height * scale;
        element.style.display = '';

        if (element.dataset['editor'] !== undefined) {
          const wide = Math.max(across, EDITOR_PX);
          // Over the block, or centred on an arrow's label
          const [middleX, middleY] = isArrowKey(key)
            ? [wide / 2, element.offsetHeight / 2]
            : [0, 0];
          const left = Math.max(EDGE_PX, Math.min(corner.x - middleX, width - wide - EDGE_PX));
          const top = Math.max(
            EDGE_PX,
            Math.min(corner.y - middleY, height - element.offsetHeight - EDGE_PX),
          );
          element.style.width = `${String(wide)}px`;
          element.style.minHeight = `${String(down)}px`;
          element.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
        } else {
          const turned = fields.angle ? ` rotate(${String(fields.angle)}turn)` : '';
          element.style.width = `${String(across)}px`;
          element.style.height = `${String(down)}px`;
          element.style.transform = `translate(${String(corner.x)}px, ${String(corner.y)}px)${turned}`;
        }
      }

      frame = requestAnimationFrame(place);
    };

    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [busy, engine]);

  if (!busy) {
    return null;
  }

  return (
    <div ref={layer} className="block-layer" data-testid="block-layer">
      {outlines.map(({ brick, colour, why }, at) => (
        <div
          key={`${String(at)}-${String(brick)}`}
          className="block-outline"
          data-brick={keyOf(brick)}
          data-why={why}
          style={colour === undefined ? undefined : { outlineColor: colour }}
        >
          {why !== undefined && (
            <span className="block-mark" role="img" aria-label={why} title={why}>
              !
            </span>
          )}
        </div>
      ))}
      {draft && (
        <div key={draft.key} className="block-editor" data-brick={draft.key} data-editor="">
          {draft.copy ? (
            <CopyEditor
              engine={engine}
              draft={draft}
              copy={draft.copy}
              names={names}
              choices={choices}
              lines={lines}
            />
          ) : (
            <BlockEditor
              engine={engine}
              draft={draft}
              names={names}
              choices={choices}
              page={page}
            />
          )}
        </div>
      )}
    </div>
  );
}

// The middle of an arrow's label, where its formula is typed
function labelOf(
  { editor }: BlockEngine,
  key: string,
):
  | { x: number; y: number; width: number; height: number; hidden?: boolean; angle?: number }
  | undefined {
  const arrow = editor.arrowOf(key);
  const centre = arrow && (editor.labelOf(key) ?? editor.routePoint(key, arrow.labelAt));
  return centre && { x: centre.x, y: centre.y, width: 0, height: 0 };
}

// A line's result in a few words, as a copy shows it
const worth = (result: LineResult | undefined): string | undefined => result?.error ?? result?.text;

// A fault as the editor says it once it may: one left half typed is none
const faultWords = ({ error, unfinished }: LineResult): string | undefined =>
  unfinished ? 'To finish' : error;

// The blocks that show a line: its own, or that of the copy it is a line of
function bricksOf(line: Variable | undefined, sections: readonly VariableSection[]): number[] {
  const copy = sections.find(({ id, copyOf }) => copyOf !== undefined && id === line?.section);
  return copy?.brick === undefined ? (line?.blocks ?? []).map(({ brick }) => brick) : [copy.brick];
}

// A press on another block while one is typed writes its name where the caret is, a copy's being that of its
// first result; one elsewhere keeps what is typed and goes on
function usePress(
  blocks: BlockEngine['blocks'],
  names: ReadonlyMap<string, Variable>,
  card: RefObject<HTMLDivElement | null>,
  insertRef: RefObject<((name: string) => void) | undefined>,
): void {
  useEffect(() => {
    const onPress = (event: PointerEvent): void => {
      const target = event.target as Node;

      if (event.button !== 0 || card.current?.contains(target)) {
        return;
      }

      const key =
        target instanceof HTMLCanvasElement ? blocks.at(event.clientX, event.clientY) : undefined;
      const copy = key === undefined ? undefined : blocks.copyOf(key);
      const other =
        key === undefined
          ? undefined
          : copy
            ? copyLines(copy.id, 'result')[0]
            : blocks.of(key)?.line;
      const name = other && [...names].find(([, line]) => line.id === other.id)?.[0];

      if (key === blocks.draft?.key || (name !== undefined && insertRef.current)) {
        event.preventDefault();
        event.stopPropagation();

        if (key !== blocks.draft?.key && name !== undefined) {
          insertRef.current?.(name);
        }

        return;
      }

      blocks.finish();
    };
    // The keyboard stays in the field when a press wrote a name
    const onMouse = (event: MouseEvent): void => {
      if (event.target instanceof HTMLCanvasElement && blocks.draft) {
        event.preventDefault();
      }
    };

    window.addEventListener('pointerdown', onPress, { capture: true });
    window.addEventListener('mousedown', onMouse, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', onPress, { capture: true });
      window.removeEventListener('mousedown', onMouse, { capture: true });
    };
  }, [blocks, card, insertRef, names]);
}

// The card typed in over a block: Enter and Escape close it, as leaving it by the keyboard does
function EditorCard({
  blocks,
  card,
  label,
  children,
}: {
  blocks: BlockEngine['blocks'];
  card: RefObject<HTMLDivElement | null>;
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      ref={card}
      className="block-card"
      data-list-under=""
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter') {
          event.preventDefault();
          blocks.finish();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          blocks.giveUp();
        }
      }}
      onBlur={(event) => {
        // Left by the keyboard for another part of the page
        if (event.relatedTarget && !card.current?.contains(event.relatedTarget)) {
          blocks.finish();
        }
      }}
    >
      {children}
    </div>
  );
}

function NameField({
  blocks,
  name,
  autoFocus = false,
}: {
  blocks: BlockEngine['blocks'];
  name: string;
  autoFocus?: boolean;
}): ReactElement {
  return (
    <input
      className="block-name"
      aria-label="Name"
      value={name}
      spellCheck={false}
      autoFocus={autoFocus}
      onFocus={(event) => {
        event.currentTarget.select();
      }}
      onChange={(event) => {
        blocks.type({ name: event.target.value });
      }}
    />
  );
}

// The name of a copy of a calculation and its own inputs, with what it gives as they are typed
function CopyEditor({
  engine,
  draft,
  copy,
  names,
  choices,
  lines,
}: {
  engine: BlockEngine;
  draft: BlockDraft;
  copy: NonNullable<BlockDraft['copy']>;
  names: ReadonlyMap<string, Variable>;
  choices: readonly Choice[];
  lines: readonly Variable[];
}): ReactElement {
  const { blocks } = engine;
  const card = useRef<HTMLDivElement>(null);
  // The field the keyboard is in takes the name of a block pressed
  const insertRef = useRef<((name: string) => void) | undefined>(undefined);
  const [tried, setTried] = useState<ReadonlyMap<number, LineResult>>(new Map());
  const [settled, setSettled] = useState(true);
  // An input each arrow has for itself is the arrows' to give
  const inputs = copyLines(copy.section.id, 'input', lines).filter(({ perArrow }) => !perArrow);
  const results = copyLines(copy.section.id, 'result', lines);
  const { section, inputs: typed } = copy;

  useEffect(() => {
    const trial = Object.entries(typed).flatMap(([id, input]) =>
      input.trim() === '' ? [] : [{ id: Number(id), input }],
    );

    if (trial.length > 0) {
      blocks.attempt(trial, false, (answer) => {
        setTried(answer.results);
      });
    }
  }, [blocks, typed]);

  usePress(blocks, names, card, insertRef);

  return (
    <EditorCard blocks={blocks} card={card} label="Calculation">
      <NameField blocks={blocks} name={draft.name} autoFocus={inputs.length === 0} />
      {inputs.map((line, at) => (
        <CopyInput
          key={line.id}
          line={line}
          value={typed[line.id] ?? inputOf(line)}
          choices={choices}
          autoFocus={at === 0}
          insertRef={insertRef}
          onChange={(input) => {
            blocks.type({ copy: { section, inputs: { ...typed, [line.id]: input } } });
          }}
          result={tried.get(line.id)}
          onSettled={setSettled}
          onDone={(kept) => {
            if (kept) {
              blocks.finish();
            } else {
              blocks.giveUp();
            }
          }}
        />
      ))}
      {results.map((line) => {
        const result = tried.get(line.id) ?? line.result;
        const faulty = result?.error !== undefined;

        return (
          <output
            key={line.id}
            className="block-result"
            data-error={faulty && settled ? '' : undefined}
            data-test={result?.test === undefined ? undefined : String(result.test)}
          >
            {line.line ?? line.name}: {faulty && !settled ? '' : (worth(result) ?? '')}
          </output>
        );
      })}
    </EditorCard>
  );
}

function CopyInput({
  line,
  value,
  choices,
  autoFocus,
  insertRef,
  result,
  onChange,
  onSettled,
  onDone,
}: {
  line: Variable;
  value: string;
  choices: readonly Choice[];
  autoFocus: boolean;
  insertRef: RefObject<((name: string) => void) | undefined>;
  result: LineResult | undefined;
  onChange: (input: string) => void;
  onSettled: (settled: boolean) => void;
  onDone: (kept: boolean) => void;
}): ReactElement {
  const own = useRef<((name: string) => void) | undefined>(undefined);
  const name = line.line ?? line.name;

  return (
    <div
      className="block-input"
      onFocus={() => {
        insertRef.current = (word) => own.current?.(word);
      }}
    >
      <span aria-hidden="true">{name}</span>
      <FormulaField
        value={value}
        choices={choices}
        label={name}
        autoFocus={autoFocus}
        className="block-formula"
        insertRef={own}
        result={result}
        onSettled={onSettled}
        onChange={onChange}
        onKey={(key) => {
          if (key !== 'Tab') {
            onDone(key === 'Enter');
          }
        }}
      />
    </div>
  );
}

// The name, the formula and what it gives, over the block being typed
function BlockEditor({
  engine,
  draft,
  names,
  choices,
  page,
}: {
  engine: BlockEngine;
  draft: BlockDraft;
  names: ReadonlyMap<string, Variable>;
  choices: readonly Choice[];
  page: number;
}): ReactElement {
  const { blocks } = engine;
  const card = useRef<HTMLDivElement>(null);
  const insertRef = useRef<((name: string) => void) | undefined>(undefined);
  // What it gives, and for what was typed: a fault is only that of what is there now
  const [tried, setTried] = useState<{ input: string; result: LineResult | undefined }>({
    input: draft.input,
    result: draft.line?.result,
  });
  const [settled, setSettled] = useState(true);
  const id = draft.line?.id ?? NEW_LINE;
  const { input } = draft;
  const arrow = isArrowKey(draft.key);
  // Nothing typed yet but "=", or a label written by hand
  const bare = ['', '='].includes(input.trim()) || (arrow && !input.trim().startsWith('='));
  const result = bare ? undefined : tried.result;
  const now = tried.input === input;

  // What it gives as it is typed: the server calculates, nothing is written
  useEffect(() => {
    if (bare) {
      return;
    }

    blocks.attempt([{ id, input, ...(id === NEW_LINE ? { home: page } : {}) }], false, (answer) => {
      setTried({ input, result: answer.results.get(id) });
    });
  }, [bare, blocks, id, input, page]);

  usePress(blocks, names, card, insertRef);

  // A fault waits for a pause
  const faulty = result?.error !== undefined;
  const said = settled && now;

  return (
    <EditorCard blocks={blocks} card={card} label="Formula">
      {!arrow && <NameField blocks={blocks} name={draft.name} />}
      <FormulaField
        value={input}
        choices={choices}
        label="Value or formula"
        autoFocus
        selectOnFocus={draft.line !== undefined && draft.line.formula === undefined}
        className="block-formula"
        insertRef={insertRef}
        pieces={inked(input, names).map(({ text, rank }) => ({
          text,
          colour: rank === undefined ? undefined : nameColour(rank),
        }))}
        result={now ? result : undefined}
        onSettled={setSettled}
        onChange={(value) => {
          blocks.type({ input: value });
        }}
        onKey={(key, back) => {
          if (key === 'Tab') {
            if (back) {
              card.current?.querySelector<HTMLInputElement>('.block-name')?.focus();
            }

            return;
          }

          if (key === 'Enter') {
            blocks.finish();
          } else {
            blocks.giveUp();
          }
        }}
      />
      <output
        className="block-result"
        data-error={faulty && said && !result.unfinished ? '' : undefined}
        data-unfinished={faulty && said && result.unfinished ? '' : undefined}
        data-test={result?.test === undefined ? undefined : String(result.test)}
      >
        {faulty ? (said ? faultWords(result) : '\u00a0') : (result?.text ?? '\u00a0')}
      </output>
      {result?.note !== undefined && now && <small className="block-note">{result.note}</small>}
    </EditorCard>
  );
}
