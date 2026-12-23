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
import { resultWords, waiting, type LineResult, type VariableSection } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Variable } from '../../api/variables.js';
import {
  copyLines,
  isFormula,
  lineOfBrick,
  NEW_LINE,
  typedOf,
  type BlockDraft,
} from '../../board/blocks.js';
import { trialsOf } from '../../board/block-trials.js';
import {
  arriving,
  emptyAfter,
  frameOf,
  linkOf,
  nearest,
  valueOf,
} from '../../board/block-pointing.js';
import type { BoardEngine } from '../../board/board-engine.js';
import { isArrowKey } from '../../board/arrows.js';
import { boardToScreen } from '../../board/camera.js';
import { inked, nameColour, namesOn, writtenName } from '../../board/formula-names.js';
import { asSeen } from '../../board/formula-pieces.js';
import { boardSections, fieldOf, nameOf } from '../../board/lines.js';
import { keyOf } from '../../board/live-layer.js';
import {
  drawsCurves,
  drawsSurface,
  holdsPlot,
  holdsSurface,
  plotCode,
  SURFACE_SIGN,
  surfaceCode,
  untilLoaded,
} from '../../board/plot-code.js';
import { titleHolds } from '../../board/title-place.js';
import { boardVariables } from '../../board/variables.js';
import { loadedOnce } from '../loaded.js';
import { holesOf } from '../variables-page/drawn-caret.js';
import { FormulaField, type FieldHandle, type Way } from '../variables-page/formula-field.js';
import { choicesOf, type Choice } from '../variables-page/proposals.js';
import { UnitField } from '../variables-page/unit-field.js';
import { SelectedBox } from './selected-box.js';
import './blocks.css';

// A plot's preview and the surface of one entered, fetched with the plots' code (plot-code.ts): as one is typed or
// selected, so that they are there when they are needed
const plotPreview = loadedOnce(() =>
  untilLoaded(() => import('./plot-preview.js')).then((module) => module.PlotPreview),
);
const plotEntry = loadedOnce(() =>
  untilLoaded(() => import('./plot-entry.js')).then((module) => module.PlotEntry),
);
// And a surface's, apart: a plot fetches nothing of them
const surfacePreview = loadedOnce(() =>
  untilLoaded(() => import('./surface-preview.js')).then((module) => module.SurfacePreview),
);
const surfaceEntry = loadedOnce(() =>
  untilLoaded(() => import('./surface-entry.js')).then((module) => module.SurfaceEntry),
);

/** What the layer uses of the engine (the engine itself fits). */
type BlockEngine = Pick<
  BoardEngine,
  'blocks' | 'editor' | 'view' | 'viewport' | 'play' | 'inspector'
>;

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
// The width of the one opened among the words of a text, and how far from their line it is
const AMONG_PX = 320;
const UNDER_LINE_PX = 8;
// The tool bar at the board's foot, which the editor stays above
const TOOLS_PX = 76;
// The least width of a value's slider, and how far what stands beside a box is from it
const SLIDER_PX = 180;
// Those of a plot, each with its name; and how far they are from its side when there is no room under it
const PLOT_SLIDERS_PX = 300;
const SIDE_PX = 40;
const BESIDE_PX = 10;
// The slider stands under the box's size and its handles; the title keeps clear of the handle over a narrow box
const UNDER_PX = 72;
const HANDLE_PX = 18;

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
            why: `${nameOf(line)}: ${line.result?.error ?? 'False'}`,
          }))
        : [],
    );
    const typed = draft?.copy ? Object.values(draft.copy.inputs).join(' ; ') : draft?.input;
    const read =
      typed === undefined
        ? []
        : inked(typed, names, (of) => lineOfBrick(of, lines)?.line).flatMap(
            ({ line, brick: box, rank }) =>
              [...new Set([...bricksOf(line, sections), ...(box === undefined ? [] : [box])])].map(
                (brick) => ({ brick, colour: nameColour(rank ?? 0) }),
              ),
          );

    return [...read, ...failing].slice(0, MAX_OUTLINES);
  }, [draft, lines, names, sections]);

  const layer = useRef<HTMLDivElement>(null);
  // The box selected alone, for its title and its slider
  const alone = useSyncExternalStore(engine.inspector.subscribe, () => blocks.selected());
  const chosen = draft || alone === undefined || isArrowKey(alone) ? undefined : alone;
  // A block just made goes from the page's reference to the server's number at the next reading of the board: it is the
  // same box, whose slider keeps the hand on it and the keys pressed
  const [mounted, setMounted] = useState(chosen);
  const same =
    mounted !== undefined &&
    chosen !== undefined &&
    engine.editor.keyNow(mounted) === engine.editor.keyNow(chosen);

  if (mounted !== chosen && !same) {
    setMounted(chosen);
  }

  const busy = !off && (draft !== undefined || outlines.length > 0 || chosen !== undefined);

  const entered = useSyncExternalStore(blocks.subscribe, () => blocks.entered);
  const drawing = draft !== undefined && drawsCurves(draft.input);
  const raising = draft !== undefined && drawsSurface(draft.input);
  const shown = chosen === undefined ? '' : (engine.editor.fieldsOf(chosen)?.text ?? '');
  const plotted = holdsPlot(shown);
  const raised = holdsSurface(shown);

  useEffect(() => {
    if (drawing) {
      void plotCode.ask();
      void plotPreview.load();
    }

    if (raising) {
      void surfaceCode.ask();
      void surfacePreview.load();
    }

    if (plotted) {
      void (raised ? surfaceEntry : plotEntry).load();
    }
  }, [drawing, plotted, raised, raising]);

  // Anything else selected, or opened, leaves the plot entered
  useEffect(() => {
    if (entered !== undefined && (off || entered !== chosen)) {
      blocks.leave();
    }
  }, [blocks, chosen, entered, off]);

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
          const wide = blocks.draft?.among ? AMONG_PX : Math.max(across, EDITOR_PX);
          // Over the block, or centred on an arrow's label
          const [middleX, middleY] = isArrowKey(key)
            ? [wide / 2, element.offsetHeight / 2]
            : [0, 0];
          let left = corner.x - middleX;
          let top = corner.y - middleY;
          // Among the words of a text: under its line, over it where there is no room
          const among = blocks.draft?.among?.place();

          if (among) {
            const tall = element.offsetHeight;
            left = among.x - UNDER_LINE_PX;
            top = among.y + UNDER_LINE_PX;

            if (top + tall > height - TOOLS_PX && among.top - tall > UNDER_LINE_PX + EDGE_PX) {
              top = among.top - tall - UNDER_LINE_PX;
            }
          }

          left = Math.max(EDGE_PX, Math.min(left, width - wide - EDGE_PX));
          top = Math.max(EDGE_PX, Math.min(top, height - element.offsetHeight - TOOLS_PX));
          element.style.width = `${String(wide)}px`;
          element.style.minHeight = among ? '' : `${String(down)}px`;
          element.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
        } else if (element.dataset['place'] !== undefined) {
          // Over the box at its left, or under it: the slider across its width, the next steps in their own
          const over = element.dataset['place'] === 'title';
          const next = element.dataset['place'] === 'next';
          const least = element.dataset['of'] === 'plot' ? PLOT_SLIDERS_PX : SLIDER_PX;
          const wide = next ? element.offsetWidth : Math.max(across, least);
          const middle = corner.x + across / 2;
          let left = Math.max(
            EDGE_PX,
            over
              ? Math.min(corner.x, middle - HANDLE_PX - element.offsetWidth)
              : Math.min(middle - wide / 2, width - wide - EDGE_PX),
          );
          let top = over ? corner.y - element.offsetHeight - BESIDE_PX : corner.y + down + UNDER_PX;
          let own = wide;
          const lowest = height - TOOLS_PX - element.offsetHeight;

          // The tool bar would cover what is moved: at the plot's side, where its curve is still seen
          if (least === PLOT_SLIDERS_PX && top > lowest) {
            const right = corner.x + across + SIDE_PX;
            const before = corner.x - SIDE_PX - least;
            own = least;
            top = Math.max(EDGE_PX, Math.min(corner.y, lowest));
            left =
              right + least + EDGE_PX <= width
                ? right
                : before >= EDGE_PX
                  ? before
                  : Math.max(EDGE_PX, width - least - EDGE_PX);
          }

          element.style.width = over || next ? '' : `${String(own)}px`;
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
  }, [blocks, busy, engine]);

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
      {chosen !== undefined && (
        <SelectedBox
          key={same ? mounted : chosen}
          desk={blocks}
          brick={chosen}
          namesHere={() => namesOn(page, lines, pages, sections)}
        />
      )}
      {entered !== undefined && entered === chosen && (
        <div key={`plot-${entered}`} className="block-entered" data-brick={entered}>
          {raised ? (
            <surfaceEntry.Slot desk={blocks} brick={entered} />
          ) : (
            <plotEntry.Slot desk={blocks} brick={entered} />
          )}
        </div>
      )}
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
const worth = (result: LineResult | undefined): string | undefined =>
  result?.error ?? resultWords(result);

// A fault as the editor says it once it may: one left half typed is none
const faultWords = ({ error, unfinished }: LineResult, boxes: number): string | undefined =>
  boxes > 0
    ? `Waiting for ${boxes === 1 ? 'one box' : `${String(boxes)} boxes`}`
    : unfinished
      ? 'To finish'
      : error;

// The blocks that show a line: its own, or that of the copy it is a line of
function bricksOf(line: Variable | undefined, sections: readonly VariableSection[]): number[] {
  const copy = sections.find(({ id, copyOf }) => copyOf !== undefined && id === line?.section);
  return copy?.brick === undefined ? (line?.blocks ?? []).map(({ brick }) => brick) : [copy.brick];
}

// A press on a box with a value while a formula is typed writes it where one is expected, in place of the one
// just pressed; Ctrl, or a drag on over others, adds to it (docs/specs/formulas-for-people.md, items 9 to 11).
// A press elsewhere keeps what is typed and goes on. Returned: the box pressed or pointed at last
function usePress(
  blocks: BlockEngine['blocks'],
  names: ReadonlyMap<string, Variable>,
  card: RefObject<HTMLDivElement | null>,
  handleRef: RefObject<FieldHandle | undefined>,
): RefObject<string | undefined> {
  const last = useRef<string | undefined>(undefined);

  useEffect(() => {
    // The boxes of the drag under way
    let dragged: Set<string> | undefined;
    const put = (key: string, more: boolean): boolean => {
      const field = handleRef.current;
      // In a list's square brackets, a frame gives the numbers of the blocks it holds
      // (docs/specs/plots-and-algebra.md, item 23)
      const square = field?.square() === true;
      const frame = field?.lists() === true || square ? frameOf(blocks, key) : undefined;
      const framed =
        frame === undefined
          ? undefined
          : square
            ? `values(${writtenName(frame)})`
            : writtenName(frame);
      const link = linkOf(blocks, key, names) ?? framed;

      if (!field || link === undefined || !field.write(link, more)) {
        return false;
      }

      blocks.read([key]);
      last.current = key;
      return true;
    };
    const under = (event: PointerEvent): string | undefined =>
      event.target instanceof HTMLCanvasElement
        ? blocks.at(event.clientX, event.clientY)
        : undefined;

    const onPress = (event: PointerEvent): void => {
      if (event.button !== 0 || card.current?.contains(event.target as Node)) {
        return;
      }

      const key = under(event);
      const own = key !== undefined && key === blocks.draft?.key;

      if (own || (key !== undefined && put(key, event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        event.stopPropagation();
        dragged = own ? undefined : new Set([key]);
        return;
      }

      blocks.finish();
    };
    const onMove = (event: PointerEvent): void => {
      if (!dragged) {
        return;
      }

      if (event.buttons === 0) {
        dragged = undefined;
        return;
      }

      event.stopPropagation();
      const key = under(event);

      if (key !== undefined && key !== blocks.draft?.key && !dragged.has(key)) {
        dragged.add(key);
        put(key, true);
      }
    };
    const onRelease = (): void => {
      dragged = undefined;
    };
    // The keyboard stays in the field when a press wrote a value
    const onMouse = (event: MouseEvent): void => {
      if (event.target instanceof HTMLCanvasElement && blocks.draft) {
        event.preventDefault();
      }
    };

    const first = { capture: true };
    window.addEventListener('pointerdown', onPress, first);
    window.addEventListener('pointermove', onMove, first);
    window.addEventListener('pointerup', onRelease, first);
    window.addEventListener('mousedown', onMouse, first);
    return () => {
      window.removeEventListener('pointerdown', onPress, first);
      window.removeEventListener('pointermove', onMove, first);
      window.removeEventListener('pointerup', onRelease, first);
      window.removeEventListener('mousedown', onMouse, first);
    };
  }, [blocks, card, handleRef, names]);

  return last;
}

// What an arrow key points at while a formula is typed: the nearest box with a value that way, from the one
// pointed at last or from the block itself
function usePoint(
  blocks: BlockEngine['blocks'],
  names: ReadonlyMap<string, Variable>,
  last: RefObject<string | undefined>,
): (way: Way, on: boolean) => string | undefined {
  return (way, on) => {
    const from = on ? last.current : blocks.draft?.key;
    const found = from === undefined ? undefined : nearest(blocks, from, way, names);

    if (found) {
      last.current = found.key;
      blocks.read([found.key]);
    }

    return found?.link;
  };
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
          blocks.finish(emptyAfter(blocks, blocks.draft?.line));
        } else if (event.key === 'Escape') {
          event.preventDefault();
          blocks.giveUp();
        }
      }}
      onBlur={(event) => {
        // Left by the keyboard for another part of the page
        if (blocks.draft && event.relatedTarget && !card.current?.contains(event.relatedTarget)) {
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
  label = 'Name',
  autoFocus = false,
}: {
  blocks: BlockEngine['blocks'];
  name: string;
  label?: string;
  autoFocus?: boolean;
}): ReactElement {
  return (
    <input
      className="block-name"
      aria-label={label}
      placeholder={`+ ${label}`}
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
  // The field the keyboard is in takes the box pressed
  const handleRef = useRef<FieldHandle | undefined>(undefined);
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
      trialsOf(blocks).attempt(trial, false, (answer) => {
        setTried(answer.results);
      });
    }
  }, [blocks, typed]);

  const last = usePress(blocks, names, card, handleRef);
  const onPoint = usePoint(blocks, names, last);

  return (
    <EditorCard blocks={blocks} card={card} label="Calculation">
      <NameField blocks={blocks} name={draft.name} autoFocus={inputs.length === 0} />
      {inputs.map((line, at) => (
        <CopyInput
          key={line.id}
          line={line}
          value={typed[line.id] ?? fieldOf(line)}
          choices={choices}
          autoFocus={at === 0}
          handleRef={handleRef}
          onPoint={onPoint}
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
            data-error={faulty && settled && !waiting(result) ? '' : undefined}
            data-test={result?.test === undefined ? undefined : String(result.test)}
          >
            {nameOf(line)}: {faulty && !settled ? '' : (worth(result) ?? '')}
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
  handleRef,
  onPoint,
  result,
  onChange,
  onSettled,
  onDone,
}: {
  line: Variable;
  value: string;
  choices: readonly Choice[];
  autoFocus: boolean;
  handleRef: RefObject<FieldHandle | undefined>;
  onPoint: (way: Way, on: boolean) => string | undefined;
  result: LineResult | undefined;
  onChange: (input: string) => void;
  onSettled: (settled: boolean) => void;
  onDone: (kept: boolean) => void;
}): ReactElement {
  const name = nameOf(line);

  return (
    <div className="block-input">
      <span aria-hidden="true">{name}</span>
      <FormulaField
        value={value}
        choices={choices}
        label={name}
        autoFocus={autoFocus}
        className="block-formula"
        handleRef={handleRef}
        onPoint={onPoint}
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

// The ids the product and the sum of what the arrows bring are tried under
const PRODUCT = NEW_LINE - 1;
const SUM = NEW_LINE - 2;

// What the arrows of a block bring, first in the list: their product and their sum while nothing is typed yet,
// with what they give, each value, and their total
function useArriving(
  blocks: BlockEngine['blocks'],
  draft: BlockDraft,
  names: ReadonlyMap<string, Variable>,
  page: number,
): readonly Choice[] {
  const { key } = draft;
  const formula = isFormula(draft.input);
  const start = draft.input.trim() === '=';
  const found = useMemo(() => arriving(blocks, key, names), [blocks, key, names]);
  const [tried, setTried] = useState<ReadonlyMap<number, LineResult>>(new Map());
  const links = found.map(({ link }) => link);
  const product = links.join(' * ');
  const sum = links.join(' + ');
  const several = links.length > 1;

  useEffect(() => {
    if (formula) {
      blocks.read(found.map((one) => one.key));
    }
  }, [blocks, formula, found]);

  useEffect(() => {
    if (!start || !several) {
      return;
    }

    trialsOf(blocks).attempt(
      [
        { id: PRODUCT, input: `= ${product}`, home: page },
        { id: SUM, input: `= ${sum}`, home: page },
      ],
      false,
      ({ results }) => {
        setTried(results);
      },
    );
  }, [blocks, page, product, several, start, sum]);

  return useMemo(() => {
    const all: Choice[] = [];
    const add = (id: number, written: string, note: string): void => {
      const worth = tried.get(id)?.text;

      if (worth !== undefined) {
        all.push({
          name: asSeen(written).replaceAll(' * ', ' × '),
          put: ` ${written}`,
          worth,
          note,
          lead: true,
        });
      }
    };

    if (start && several) {
      add(PRODUCT, product, 'Their product');
      add(SUM, sum, 'Their sum');
    }

    for (const { key: from, link } of found) {
      const name = asSeen(link);
      const held = valueOf(blocks, from);
      all.push({
        name,
        put: link,
        note: 'By its arrow',
        ...(held === undefined || held === name ? {} : { worth: held }),
        lead: true,
      });
    }

    if (found.length > 0) {
      all.push({ name: 'arriving', note: 'The total of its arrows', lead: true });
    }

    return all;
  }, [blocks, found, product, several, start, sum, tried]);
}

// Where the last press on the board was, in the window: a double click on a title opens the title
let pressed: { x: number; y: number } | undefined;

if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    ({ target, clientX, clientY }) => {
      pressed = target instanceof HTMLCanvasElement ? { x: clientX, y: clientY } : undefined;
    },
    { capture: true },
  );
}

// Whether that press was on the title a block shows, as its lines are drawn
function onTitle({ editor, view, viewport }: BlockEngine, key: string): boolean {
  const fields = editor.fieldsOf(key);
  const board = document.querySelector('canvas')?.getBoundingClientRect();
  const measure = editor.measure();

  if (!fields || !board || !pressed || !measure) {
    return false;
  }

  return titleHolds(
    fields,
    {
      x: view.centerX + (pressed.x - board.left - viewport.width / 2) / view.scale,
      y: view.centerY + (pressed.y - board.top - viewport.height / 2) / view.scale,
    },
    measure,
  );
}

// The title, the formula or the value with its unit, and what it gives, over the block being typed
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
  const handleRef = useRef<FieldHandle | undefined>(undefined);
  // What it gives, and for what was typed: a fault is only that of what is there now
  const [tried, setTried] = useState<{ input: string; result: LineResult | undefined }>({
    input: draft.input,
    result: draft.line?.result,
  });
  const [settled, setSettled] = useState(true);
  const id = draft.line?.id ?? NEW_LINE;
  const { input, loose, key } = draft;
  const unit = draft.unit.trim();
  const typed = typedOf(draft);
  const arrow = isArrowKey(key);
  const formula = isFormula(input);
  const [titled] = useState(() => !arrow && draft.name !== '' && onTitle(engine, key));
  // Nothing typed yet but "=", or a label written by hand
  const bare = ['', '='].includes(input.trim()) || (arrow && !formula);
  const result = bare ? undefined : tried.result;
  const now = tried.input === input;
  const among = draft.among !== undefined;
  const brick = arrow || among ? undefined : blocks.idOf(key);

  // What it gives as it is typed: the server calculates, nothing is written
  useEffect(() => {
    if (bare) {
      return;
    }

    trialsOf(blocks).attempt(
      [
        {
          id,
          input: typed,
          ...(id === NEW_LINE ? { home: page } : {}),
          ...(brick === undefined ? {} : { brick }),
          ...(formula ? { unit: unit === '' ? null : unit, loose } : {}),
          ...(arrow ? {} : among ? { words: true } : { fill: true }),
        },
      ],
      false,
      (answer) => {
        setTried({ input, result: answer.results.get(id) });
      },
    );
  }, [among, arrow, bare, blocks, brick, formula, id, input, loose, page, typed, unit]);

  const last = usePress(blocks, names, card, handleRef);
  const onPoint = usePoint(blocks, names, last);
  const arriving = useArriving(blocks, draft, names, page);
  const proposed = useMemo(() => {
    const brought = new Set(arriving.map(({ put }) => put));
    return arriving.length === 0
      ? choices
      : [...arriving, ...choices.filter(({ name, put }) => !brought.has(put ?? name))];
  }, [arriving, choices]);

  // A fault waits for a pause; an empty box is something to fill (docs/specs/plots-and-algebra.md, item 34)
  const faulty = result?.error !== undefined;
  const boxes = now && result?.spots ? holesOf(input, result.spots).length : 0;
  const toFill = (result !== undefined && waiting(result)) || boxes > 0;
  const said = settled && now;
  // The unit of a result is in its own place, beside its number
  const shownIn = result?.unit ?? '';
  const measured =
    formula &&
    !arrow &&
    !faulty &&
    result?.number !== undefined &&
    result.plot === undefined &&
    result.answer === undefined;
  const text = result?.text ?? '\u00a0';
  const gives = faulty
    ? said
      ? faultWords(result, boxes)
      : '\u00a0'
    : measured
      ? result.exact === undefined && result.calculated !== true
        ? (result.number ?? text)
        : (resultWords(result) ?? text)
      : text;
  const focus = (what: string): void => {
    card.current?.querySelector<HTMLInputElement>(what)?.focus();
  };
  const unitField = (
    <UnitField
      value={draft.unit}
      natural={formula ? shownIn : ''}
      onChange={(changed) => {
        blocks.type({ unit: changed });
      }}
      onTab={(back) => {
        focus(back ? FORMULA : TITLE);
      }}
    />
  );
  const count = (without: boolean): void => {
    blocks.type({ loose: without });
    focus(FORMULA);
  };

  return (
    <EditorCard blocks={blocks} card={card} label={formula || arrow ? 'Formula' : 'Value'}>
      {!arrow && !among && (
        <NameField blocks={blocks} name={draft.name} label="Title" autoFocus={titled} />
      )}
      <div className="block-typed">
        <FormulaField
          value={input}
          choices={proposed}
          label="Value or formula"
          autoFocus={!titled}
          selectOnFocus={draft.line !== undefined && draft.line.formula === undefined}
          className="block-formula"
          handleRef={handleRef}
          onPoint={onPoint}
          pieces={inked(input, names, (of) => lineOfBrick(of)?.line).map(
            ({ text: part, rank }) => ({
              text: part,
              colour: rank === undefined ? undefined : nameColour(rank),
            }),
          )}
          drawn={formula && !bare ? tried.result : undefined}
          palette="above"
          result={now ? result : undefined}
          onSettled={setSettled}
          onChange={(value) => {
            // A value made a formula leaves its unit
            blocks.type({ input: value, ...(isFormula(value) && !formula ? { unit: '' } : {}) });
          }}
          onKey={(pressed, back) => {
            if (pressed === 'Tab') {
              focus(back ? TITLE : UNIT);
            } else if (pressed === 'Enter') {
              blocks.finish(emptyAfter(blocks, blocks.draft?.line));
            } else {
              blocks.giveUp();
            }
          }}
        />
        {!formula && !arrow && unitField}
      </div>
      {(formula || faulty) && (
        <div className="block-gives">
          <output
            className="block-result"
            data-error={faulty && said && !toFill ? '' : undefined}
            data-unfinished={faulty && said && toFill ? '' : undefined}
            data-test={result?.test === undefined ? undefined : String(result.test)}
          >
            {result?.plot === undefined ? (
              gives
            ) : result.plot.startsWith(SURFACE_SIGN) ? (
              <surfacePreview.Slot plot={result.plot} />
            ) : (
              <plotPreview.Slot plot={result.plot} />
            )}
          </output>
          {measured && unitField}
        </div>
      )}
      {said && result?.units === true && !loose && (
        <button
          type="button"
          className="block-loose"
          onClick={() => {
            count(true);
          }}
        >
          Calculate without units
        </button>
      )}
      {formula && loose && (
        <button
          type="button"
          className="block-loose"
          title="Take the units into account again"
          onClick={() => {
            count(false);
          }}
        >
          Without units ✕
        </button>
      )}
      {result?.note !== undefined && now && <small className="block-note">{result.note}</small>}
    </EditorCard>
  );
}

// The fields of a block's editor that Tab goes between
const TITLE = '.block-name';
const FORMULA = '.block-formula input';
const UNIT = '.vp-unit-field';
