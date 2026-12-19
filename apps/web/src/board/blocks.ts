// The blocks that calculate on the page (docs/specs/formulas.md, step 3): the one being typed, what is
// tried while a formula is typed or a slider dragged, and each change sent to the server as one step of
// the page's history, taken back by the state the server answered. The server writes what a block shows;
// its answer is shown at once, before the page's next reading of the board.
//
// Kept small and apart from PixiJS and React: the whiteboard's first script carries it, the editor's and
// the inspector's code come after.
import {
  SHAPE_CARD,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  saveBlocks,
  tryBlocks,
  writeNumbers,
  type ArrowFace,
  type BlockChange,
  type BlockFace,
  type BlockState,
  type TrialLine,
  type Tried,
} from '../api/blocks.js';
import type { VariableSection } from '../api/lines.js';
import { comma, withLocal } from '../api/typed-numbers.js';
import type { LineBlock, Variable, VariableChange } from '../api/variables.js';
import { arrowKeyOf, isArrowKey } from './arrows.js';
import { boxContent, nearestBox, numberIn, withTitle } from './box-values.js';
import type { Undoable } from './history.js';
import { firstLine } from './first-line.js';
import { linkText } from './formula-names.js';
import { pieceOf } from './formula-pieces.js';
import {
  BARE_NUMBER,
  boardArrows,
  boardSections,
  fieldOf,
  inputOf,
  keepLines,
  nameOf,
} from './lines.js';
import { keyOf } from './live-layer.js';
import { boardVariables } from './variables.js';

// The shapes a title is written in: a frame and a card have theirs, a free text is its own
const TITLED_SHAPES = new Set([SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_DIAMOND, SHAPE_NOTE]);

/** The id a line not made yet is tried under. */
export const NEW_LINE = -1;

/**
 * BlockDraft
 *
 * Usage:  the block being typed: its brick's key, the line it shows (none for a new one), its title ("" for
 * none), its value or formula as typed, the unit beside it (a value's, or the one its result is shown in, ""
 * for the one found by itself), whether units are left out, and the brick's text before. Of a copy of a calculation: its section,
 * and the inputs typed, by their lines. An arrow's label has no name: its key says it is one.
 */
export interface BlockDraft {
  key: string;
  line: Variable | undefined;
  name: string;
  input: string;
  unit: string;
  loose: boolean;
  was: { text: string; rich: boolean };
  copy?: { section: VariableSection; inputs: Record<string, string> };
}

/**
 * BlocksHost
 *
 * Usage:  what the blocks need of the board: the page shown, a brick's fields, its id once saved and its
 * key as it is known now; a brick shown otherwise than it is saved, and kept drawn so (hold, release); the
 * history, and whether its last step drew a brick; a brick deleted, or given a text; the bricks whose arrows
 * arrive at one, and those in view; an arrow's label, and
 * one shown; a box drawn at a point of the board's element, selected; the brick under a point of the window;
 * the bricks selected; a line shown, wherever it is; a line no block here shows changed; a message shown;
 * the open text closed, one opened; boxes drawn at places from a point of the window, erased and drawn
 * again, outside of the history, which the caller keeps; the variables page the constants go to, made when
 * the project has none; an object removed by its empty text made again; the last step of the
 * history, to know whether anything was done since.
 */
export interface BlocksHost {
  page: () => number;
  fieldsOf: (key: string) => BrickFields | undefined;
  idOf: (key: string) => number | undefined;
  resolve: (key: string) => string;
  show: (key: string, fields: Partial<BrickFields>, seq?: number) => void;
  record: (step: Undoable) => void;
  forget: (step: Undoable) => void;
  madeLast: (key: string) => boolean;
  remove: (key: string) => void;
  write: (key: string, text: string, rich?: boolean) => void;
  arriving: (key: string) => readonly string[];
  inView: () => readonly string[];
  labelOf: (key: string) => string | undefined;
  label: (key: string, text: string, seq?: number) => void;
  draw: (point: { x: number; y: number }) => string | undefined;
  drawBoxes: (
    point: { x: number; y: number },
    places: readonly { x: number; y: number }[],
  ) => string[] | undefined;
  erase: (keys: readonly string[]) => void;
  redraw: (made: readonly BrickFields[], was: readonly string[]) => string[] | undefined;
  constantsPage: () => Promise<{ id: number; title: string }>;
  hold: (key: string) => void;
  release: (key: string) => void;
  refresh: () => void;
  at: (clientX: number, clientY: number) => string | undefined;
  selected: () => readonly string[];
  select: (key: string) => void;
  endsOf: (key: string) => { from: number | undefined; to: number | undefined } | undefined;
  go: (line: Variable) => void;
  saveLine: (change: VariableChange) => Promise<void>;
  notice: (message: string) => void;
  close: () => void;
  open: (key: string) => void;
  remake: (fields: BrickFields) => string | undefined;
  lastStep: () => unknown;
}

// What a block or an arrow is to the server: its id, under the one or the other
const named = (key: string | undefined, id: number): { brick: number } | { arrow: number } =>
  key !== undefined && isArrowKey(key) ? { arrow: id } : { brick: id };

// The most objects selected whose values are offered to become constants
const CONSTANTS_MOST = 200;

// The boxes of the lines put on a whiteboard, the values in a column and the formulas at their right
const BOX_STEP_X = 260;
const BOX_STEP_Y = 100;

/**
 * boxPlaces
 *
 * Args:    lines: those put on a whiteboard, in their order
 * Returns: where each box goes, from the first value's
 */
export function boxPlaces(lines: readonly Pick<Variable, 'formula'>[]): { x: number; y: number }[] {
  const given = lines.filter(({ formula }) => formula === undefined).length;
  let [left, right] = [0, 0];

  return lines.map(({ formula }) =>
    formula === undefined
      ? { x: 0, y: BOX_STEP_Y * left++ }
      : { x: given > 0 ? BOX_STEP_X : 0, y: BOX_STEP_Y * right++ },
  );
}

// How long a brick just drawn is waited for until the server numbers it
const SAVE_WAIT_MS = 15_000;
const SAVE_LOOK_MS = 30;

/**
 * lineOfBrick
 *
 * Args:    brick: an id; lines: the project's variables
 * Returns: the line the block shows and how, undefined for a brick that is no such block
 */
export function lineOfBrick(
  brick: number | undefined,
  lines: readonly Variable[] = boardVariables.all(),
): { line: Variable; block: LineBlock } | undefined {
  if (brick === undefined) {
    return undefined;
  }

  for (const line of lines) {
    const block = line.blocks?.find((candidate) => candidate.brick === brick);

    if (block) {
      return { line, block };
    }
  }

  return undefined;
}

/**
 * copyLines
 *
 * Args:    section: a copy of a calculation, or the calculation; part: the inputs, the results
 * Returns: its lines of that part, in their order
 */
export const copyLines = (
  section: number,
  part: Variable['part'],
  lines: readonly Variable[] = boardVariables.all(),
): Variable[] =>
  lines
    .filter((line) => line.section === section && line.part === part)
    .sort((a, b) => a.ord - b.ord || a.id - b.id);

// A text that may give a title to what follows it: a few words, "=", then something on the same line
const NAMED = /^\p{L}[^=<>\n]{0,40}=[^=\n]+$/u;
const OPERATION = /=.*[-+*/×·÷^(\u2212]/u;

/** Whether what is typed in a box is a formula: "=" first. */
export const isFormula = (input: string): boolean => input.trimStart().startsWith('=');

/**
 * typedOf
 *
 * Args:    draft: a block being typed
 * Returns: its value or formula as the server takes it: a number with the unit beside it
 */
export const typedOf = ({ input, unit }: Pick<BlockDraft, 'input' | 'unit'>): string => {
  const typed = input.trim();
  return unit.trim() !== '' && BARE_NUMBER.test(typed) ? `${typed} ${unit.trim()}` : typed;
};

// A line as its field holds it: a value's number apart from its unit
function fieldsOfLine(line: Variable): Pick<BlockDraft, 'input' | 'unit' | 'loose'> {
  const typed = fieldOf(line);
  const unit = line.unit ?? '';

  return {
    input:
      line.formula === undefined && unit !== '' && typed.endsWith(` ${unit}`)
        ? typed.slice(0, -unit.length - 1)
        : typed,
    unit,
    loose: line.loose === true,
  };
}

// What a draft that starts a formula holds beside it
const UNITLESS = { unit: '', loose: false };

// The title a person gave a line, "" for none
const titleOfLine = (line: Variable): string => line.title ?? line.line ?? line.name;

// Nothing typed but the "=" that opened the editor
const emptied = (draft: BlockDraft): boolean => ['', '='].includes(draft.input.trim());

/** Whether a brick's text may be a formula: not a frame's title nor a card's name. */
export const mayCalculate = (fields: Pick<BrickFields, 'shape'> | undefined): boolean =>
  fields !== undefined && fields.shape !== SHAPE_FRAME && fields.shape !== SHAPE_CARD;

/**
 * BlockDesk
 *
 * Usage:  the blocks' side of the board (engine.blocks): `draft` and `subscribe` for the editor drawn
 *         over the block, the changes, the trials.
 */
export class BlockDesk {
  /** The block being typed. */
  draft: BlockDraft | undefined;
  /** Whether the editor's code is there to take a block: until then a text stays in its field. */
  ready = false;
  private load: (() => Promise<void>) | undefined;
  private readonly listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  // The trial in flight, and the one to ask after it: the last wins
  private trying = false;
  private next: (() => void) | undefined;
  // What the bricks a trial shows otherwise were, by key
  private readonly tried = new Map<string, Partial<BrickFields>>();
  // And the labels of the arrows
  private readonly triedLabels = new Map<string, string>();
  // What Escape gave up, with the brick it was typed in and the history's last step then: Ctrl+Z right
  // after gives it back
  private dropped:
    { draft: BlockDraft; fields: BrickFields | undefined; step: unknown } | undefined;
  // What the next block to open is opened with: "=" pressed on it, or what Escape gave up
  private opening: BlockDraft | string | undefined;
  // The formulas sent and not answered yet, by their object: opened again before that, one is what was typed
  private readonly sent = new Map<string, BlockDraft>();
  /** The calculation in hand: a copy of it is placed by each press on the board, until Escape. */
  placing: VariableSection | undefined;
  /** The lines of a variables page in hand, put down whole by one press. */
  taking: readonly Variable[] | undefined;

  constructor(private readonly host: BlocksHost) {}

  /** How the editor's code is fetched, given by the shell. */
  loadedBy(load: () => Promise<void>): void {
    this.load = load;
  }

  /** The editor's code fetched, as a text opens: there by the time "=" is typed in it. */
  async prepare(): Promise<void> {
    if (!this.ready && this.load) {
      try {
        await this.load();
        this.ready = true;
      } catch {
        // Not there: what is typed stays a text
      }
    }
  }

  /** The brick under a point of the window. */
  at(clientX: number, clientY: number): string | undefined {
    return this.host.at(clientX, clientY);
  }

  /** The one brick selected, undefined for none or several. */
  selected(): string | undefined {
    const keys = this.host.selected();
    return keys.length === 1 ? keys[0] : undefined;
  }

  /** An object of the board selected alone. */
  select(key: string): void {
    this.host.select(key);
  }

  /** The bricks an arrow goes from and to, by their ids. */
  readonly ends = (
    arrow: number,
  ): { from: number | undefined; to: number | undefined } | undefined =>
    this.host.endsOf(arrowKeyOf(arrow));

  /** What a brick is called: its copy's name, its line's, else its first words. */
  readonly titleOf = (id: number | undefined): string => {
    const copy = boardSections.ofBrick(id);
    const line = lineOfBrick(id)?.line;
    const text = id === undefined ? '' : (this.host.fieldsOf(keyOf(id))?.text ?? '');
    return copy?.title ?? (line && nameOf(line)) ?? (firstLine(text).trim() || 'a block');
  };

  /** The calculation in hand, for a component (useSyncExternalStore). */
  readonly inHand = (): VariableSection | undefined => this.placing;

  /** What a press would put down, in words, for a component. */
  readonly inHandWords = (): string | undefined => {
    const [first, ...others] = this.taking ?? [];
    return (
      this.placing?.title ??
      (first && (others.length === 0 ? nameOf(first) : `${String(others.length + 1)} lines`))
    );
  };

  /** A brick's id, undefined while it is not saved. */
  idOf(key: string): number | undefined {
    return this.host.idOf(key);
  }

  /** A line shown: its block on this page, or its page opened. */
  go(id: number): void {
    const line = boardVariables.byId(id);

    if (line) {
      this.host.go(line);
    }
  }

  /** A line's own settings (its unit, its page), one step. */
  change(change: VariableChange): void {
    void this.host.saveLine(change).catch(this.refused);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly get = (): BlockDraft | undefined => this.draft;

  private tell(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** A calculation taken in hand, or none. */
  startPlacing(section: VariableSection | undefined): void {
    this.placing = section;
    this.taking = undefined;
    this.tell();
  }

  /** Lines of a variables page taken in hand, for a whiteboard. */
  startTaking(lines: readonly Variable[]): void {
    this.placing = undefined;
    this.taking = lines.length === 0 ? undefined : lines;
    this.tell();
  }

  /** A press on the board with a calculation in hand: a box there, showing a copy of it. */
  placeAt(point: { x: number; y: number }): void {
    if (this.taking) {
      this.takeAt(this.taking, point);
      return;
    }

    const of = this.placing;
    const key = of && this.host.draw(point);

    if (of && key !== undefined) {
      void this.set([{ key, change: { calculation: of.id, was: { text: '', rich: false } } }]);
    }
  }

  // Lines in hand put down: a box for each, whose own it is from then on. One step of the history with the
  // boxes: undone, the lines are back on their page before the boxes go, which would take them along
  private takeAt(lines: readonly Variable[], point: { x: number; y: number }): void {
    let keys = this.host.drawBoxes(point, boxPlaces(lines));

    if (!keys) {
      return;
    }

    this.startTaking([]);
    const first = keys;
    const fields = keys.flatMap((key) => this.host.fieldsOf(key) ?? []);
    let before: BlockState[] = [];
    const take = async (): Promise<void> => {
      const ids = await Promise.all((keys ?? []).map((key) => this.saved(key)));
      const saved = await this.send(
        ids.flatMap((id, at) => {
          const line = lines[at];
          return id === undefined || !line ? [] : [{ brick: id, take: line.id }];
        }),
      );
      before = saved.before;
    };
    const step: Undoable = {
      undo: () => {
        void this.inTurn(async () => {
          const ids = await Promise.all(first.map((key) => this.saved(this.host.resolve(key))));
          await this.send(
            before.flatMap(({ state }, at) => {
              const id = ids[at];
              return id === undefined ? [] : [{ brick: id, state }];
            }),
          );
          this.host.erase(first.map((key) => this.host.resolve(key)));
        }).catch(this.refused);
      },
      redo: () => {
        void this.inTurn(async () => {
          keys = this.host.redraw(fields, first);
          await take();
        }).catch(this.refused);
      },
    };
    this.host.record(step);
    this.inTurn(take).catch((error: unknown) => {
      // Refused: the lines are where they were, and no empty box is left
      this.host.forget(step);
      this.host.erase(keys ?? []);
      this.refused(error);
    });
  }

  /** Whether a brick's value or formula may go to a variables page: one that lives on this whiteboard. */
  mayBeConstant(key: string): boolean {
    if (isArrowKey(key) || this.copyOf(key)) {
      return false;
    }

    const shown = this.of(key);
    return shown ? shown.block.own : this.valueOf(key) !== undefined;
  }

  /** Those of the selection that may: not read for a large one, which is no set of values. */
  constantsIn(): string[] {
    const keys = this.host.selected();
    return keys.length > CONSTANTS_MOST ? [] : keys.filter((key) => this.mayBeConstant(key));
  }

  /**
   * makeConstant
   *
   * Args:    keys: bricks that hold a value or a formula
   * Purpose: "Make it a constant" (item 51): their lines go to the variables page last used, made when there is
   *          none, and the bricks go on showing them; one step of the history
   */
  async makeConstant(keys: readonly string[]): Promise<void> {
    const chosen = keys.filter((key) => this.mayBeConstant(key));

    if (chosen.some((key) => (this.titleIn(key) ?? '') === '')) {
      this.host.notice('Give it a title first: a constant is read by its name.');
      return;
    }

    try {
      const page = await this.host.constantsPage();

      if (await this.set(chosen.map((key) => ({ key, change: { constant: page.id } })))) {
        const [first = ''] = chosen;
        this.host.notice(
          chosen.length === 1
            ? `${this.titleOf(this.host.idOf(this.host.resolve(first)))} is on the page ${page.title}.`
            : `${String(chosen.length)} constants are on the page ${page.title}.`,
        );
      }
    } catch (error) {
      this.refused(error);
    }
  }

  /** The copy of a calculation a brick shows. */
  copyOf(key: string): VariableSection | undefined {
    return isArrowKey(key) ? undefined : boardSections.ofBrick(this.host.idOf(key));
  }

  /** Whether an arrow's label is not only a text: it carries a value, or "=" is typed in it. */
  carries(key: string, typed = ''): boolean {
    return typed.startsWith('=') || boardArrows.byId(this.host.idOf(key)) !== undefined;
  }

  /** What an arrow's label is changed from: its formula, or its text. */
  labelInput(key: string): string | undefined {
    const line = boardArrows.byId(this.host.idOf(key))?.line;
    const formula = line === undefined ? undefined : boardVariables.byId(line);
    return formula ? `= ${inputOf(formula).replace(/^=\s*/u, '')}` : undefined;
  }

  /**
   * label
   *
   * Args:    key: an arrow's; typed: what its label was given; was: what it was changed from
   * Purpose: "=" first makes its formula; any other text is written by hand, and nothing at all shows
   *          the value it is given again
   */
  label(key: string, typed: string, was: string): void {
    const text = typed.trim();

    if (text !== was.trim() && text !== '=') {
      void this.set([{ key, change: text.startsWith('=') ? { input: text } : { text } }]);
    }
  }

  /**
   * readTitle
   *
   * Args:    key: a box whose text was just typed; text: that text
   * Purpose: "Width = 12" gives it the title Width, and "Area = 12 * 3" makes it a formula with the title
   *          Area, when the engine can calculate it; any other text stays one
   */
  async readTitle(key: string, text: string): Promise<void> {
    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);

    if (!fields || !NAMED.test(text) || fields.text !== text || !mayCalculate(fields)) {
      return;
    }

    const held = numberIn(fields);

    if (held) {
      this.host.write(key, withTitle({ text: held.value }, held.title), true);
      return;
    }

    if (!this.ready || !OPERATION.test(text)) {
      return;
    }

    const { results } = await tryBlocks([{ id: NEW_LINE, input: text, home: this.host.page() }]);

    if (results.get(NEW_LINE)?.number !== undefined && this.host.fieldsOf(key)?.text === text) {
      const { rich = false } = fields;
      await this.set([{ key, change: { input: text, was: { text, rich } } }]);
    }
  }

  /** The line a brick's block shows. */
  of(key: string): { line: Variable; block: LineBlock } | undefined {
    return isArrowKey(key) ? undefined : lineOfBrick(this.host.idOf(key));
  }

  /**
   * open
   *
   * Args:    key: a brick whose text opens, or where "=" was typed first; typed: what was typed
   * Returns: whether the block's editor takes it: a block that calculates already, or "=" typed
   */
  open(key: string, typed?: string): boolean {
    const opening = this.opening;
    const shown = this.of(key);
    // A box that says its number itself is written in as any other, until "=" is typed first
    const known = shown?.block.plain === true ? undefined : shown;
    const copy = this.copyOf(key);
    const fields = this.host.fieldsOf(key);

    if (typeof opening === 'object') {
      this.opening = undefined;
      this.draft = { ...opening, key };
      this.hold(this.draft);
      this.tell();
      return true;
    }

    if (isArrowKey(key)) {
      const formula = this.labelInput(key);

      if (formula === undefined && (typed === undefined || !this.ready)) {
        return false;
      }

      const line = formula === undefined ? undefined : boardArrows.byId(this.host.idOf(key))?.line;
      this.draft = {
        key,
        line: line === undefined ? undefined : boardVariables.byId(line),
        name: '',
        input: this.startsWith(key) ?? typed ?? formula ?? '=',
        ...UNITLESS,
        was: { text: formula ?? this.host.labelOf(key) ?? '', rich: false },
      };
      this.tell();
      return true;
    }

    // A copy's text is the calculation's: what is typed over it is its name and its inputs
    if (copy && fields) {
      const { text, rich = false } = fields;
      this.draft = {
        key,
        line: undefined,
        name: copy.title,
        input: '',
        ...UNITLESS,
        was: { text, rich },
        copy: { section: copy, inputs: {} },
      };
      this.tell();
      return true;
    }

    const sent = known ? undefined : this.sent.get(key);

    if (sent && fields && typed === undefined && typeof opening !== 'string') {
      this.draft = sent;
      this.tell();
      return true;
    }

    if (!fields || (!known && (typed === undefined || !this.ready)) || !mayCalculate(fields)) {
      return false;
    }

    const started = this.startsWith(key);
    this.draft = {
      key,
      line: known?.line,
      name: known ? titleOfLine(known.line) : boxContent(fields).title,
      ...(known && started === undefined
        ? fieldsOfLine(known.line)
        : { input: started ?? typed ?? '=', ...UNITLESS }),
      was: { text: fields.text, rich: fields.rich === true },
    };

    this.hold(this.draft);
    this.tell();
    return true;
  }

  // A free text left empty goes when it closes: it holds something while it is typed
  private hold({ key, line, copy }: BlockDraft): void {
    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);

    if (!line && !copy && fields?.shape === SHAPE_TEXT && fields.text.trim() === '') {
      this.host.show(key, { text: '=' });
    }
  }

  /** What an object is opened with, once: "=" pressed on it, undefined when nothing was. */
  startsWith(key: string): string | undefined {
    const opening = this.opening;

    if (typeof opening !== 'string' || key !== this.startedOn) {
      return undefined;
    }

    this.opening = undefined;
    return opening;
  }

  private startedOn: string | undefined;

  /**
   * start
   *
   * Args:    key: the object selected alone
   * Returns: whether "=" pressed on it starts its formula: what it showed is written over
   */
  start(key: string): boolean {
    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);

    if (this.copyOf(key) || (!isArrowKey(key) && !mayCalculate(fields))) {
      return false;
    }

    this.startedOn = key;
    this.opening = '=';
    this.host.open(key);
    return true;
  }

  /** What is typed in the block's editor, kept for when it closes. */
  type(change: Partial<Pick<BlockDraft, 'name' | 'input' | 'unit' | 'loose' | 'copy'>>): void {
    if (this.draft) {
      this.draft = { ...this.draft, ...change };
      this.tell();
    }
  }

  /**
   * giveUp
   *
   * Purpose: Escape: the object as it was before it was typed in, what was typed kept aside for the
   *          Ctrl+Z that comes right after
   */
  giveUp(): void {
    const draft = this.draft && this.answered(this.draft);

    if (!draft) {
      this.host.close();
      return;
    }

    const brick = isArrowKey(draft.key) ? undefined : this.host.fieldsOf(draft.key);
    const changed = draft.copy
      ? Object.keys(draft.copy.inputs).length > 0
      : !emptied(draft) && (!draft.line || draft.input !== fieldsOfLine(draft.line).input);
    this.draft = undefined;

    if (brick && !draft.line && !draft.copy) {
      this.host.show(draft.key, draft.was);
    }

    this.tell();
    this.host.close();
    this.dropped = changed
      ? { draft, fields: brick && { ...brick, ...draft.was }, step: this.host.lastStep() }
      : undefined;
  }

  /**
   * takeBack
   *
   * Returns: whether Ctrl+Z gives back what Escape just gave up: its editor open again, as it was left.
   *          Anything done since is undone first, as ever
   */
  takeBack(): boolean {
    const { dropped } = this;
    this.dropped = undefined;

    if (!dropped || dropped.step !== this.host.lastStep()) {
      return false;
    }

    const { draft, fields } = dropped;
    const there = this.host.fieldsOf(draft.key) !== undefined || isArrowKey(draft.key);
    // A free text made for the formula went with it
    const key = there ? draft.key : fields && this.host.remake(fields);

    if (key === undefined) {
      return false;
    }

    this.opening = { ...draft, key };
    this.host.open(key);
    return true;
  }

  /** The editor closed by its keys: the selection closes the text, which keeps it. */
  finish(): void {
    const draft = this.draft;

    // "=" alone in a free text made for it: empty again, so that it goes as it closes
    if (draft && !isArrowKey(draft.key) && !draft.copy && !draft.line && emptied(draft)) {
      this.host.show(draft.key, draft.was);
    }

    this.host.close();
  }

  /**
   * close
   *
   * Purpose: the text closed: what was typed kept, nothing sent when nothing changed
   */
  close(): void {
    const draft = this.draft;

    if (!draft) {
      return;
    }

    this.draft = undefined;
    this.tell();
    this.keep(this.answered(draft));
  }

  // A draft opened again before its line was answered, with that line when it came since
  private answered(draft: BlockDraft): BlockDraft {
    const shown = draft.line || draft.copy ? undefined : this.of(draft.key);
    return shown && shown.block.plain !== true ? { ...draft, line: shown.line } : draft;
  }

  /**
   * keep
   *
   * Args:    draft: what was typed over a block
   * Purpose: the block made, changed, or a plain text again when its formula was emptied
   */
  keep(draft: BlockDraft): void {
    const { key, line } = draft;
    const input = isArrowKey(key) ? draft.input.trim() : typedOf(draft);
    const name = draft.name.trim();
    const empty = emptied(draft);

    if (isArrowKey(key)) {
      this.label(key, input, draft.was.text);
      return;
    }

    if (draft.copy) {
      const { section, inputs } = draft.copy;
      const changed = Object.entries(inputs).filter(([id, typed]) => {
        const known = boardVariables.byId(Number(id));
        return typed.trim() !== '' && known !== undefined && typed.trim() !== inputOf(known);
      });

      if (changed.length > 0 || (name !== '' && name !== section.title)) {
        void this.set([
          {
            key,
            change: {
              ...(name === '' || name === section.title ? {} : { name }),
              ...(changed.length === 0 ? {} : { inputs: Object.fromEntries(changed) }),
            },
          },
        ]);
      }

      return;
    }

    if (!line) {
      if (empty) {
        // "=" alone is nothing: the text as it was, a free text with none gone
        const fields = this.host.fieldsOf(key);

        if (fields && draft.was.text.trim() === '' && fields.shape === SHAPE_TEXT) {
          this.host.remove(key);
        } else if (fields) {
          this.host.show(key, draft.was);
        }

        return;
      }

      this.sent.set(key, draft);
      const sent = this.set([
        {
          key,
          change: {
            input,
            // "Area = 12 * 3" gives the title itself
            ...(name === '' && boxContent(draft.was).title === '' ? {} : { name }),
            ...(isFormula(input) && draft.unit.trim() !== '' ? { unit: draft.unit.trim() } : {}),
            ...(draft.loose ? { loose: true } : {}),
            was: draft.was,
          },
        },
      ]);
      void sent.finally(() => {
        if (this.sent.get(key) === draft) {
          this.sent.delete(key);
        }
      });
      return;
    }

    if (empty) {
      void this.set([{ key, change: { off: true, text: '' } }]);
      return;
    }

    const held = fieldsOfLine(line);
    const unit = draft.unit.trim();
    const formula = isFormula(input);
    const change: Omit<BlockChange, 'brick'> = {
      ...(input === typedOf(held) ? {} : { input }),
      ...(name === titleOfLine(line) ? {} : { name }),
      // The unit a result is shown in; a value's is in its input
      ...(formula && (unit !== held.unit || line.formula === undefined)
        ? { unit: unit === '' ? null : unit }
        : {}),
      ...(formula && draft.loose !== held.loose ? { loose: draft.loose } : {}),
    };

    if (Object.keys(change).length > 0) {
      void this.set([{ key, change }]);
    }
  }

  /**
   * set
   *
   * Args:    blocks: bricks' or arrows' keys, each with its change
   * Returns: once the server answered, whether it kept them; a refusal is said on the board and changes
   *          nothing
   * Purpose: one step of the page's history, whatever the number of blocks. A block made with the brick
   *          just drawn is the same step: undone with it, and given back with it
   */
  async set(
    blocks: readonly { key: string; change: Omit<BlockChange, 'brick' | 'arrow'> }[],
  ): Promise<boolean> {
    let made: { before: BlockState[]; after: BlockState[] } | undefined;
    const keys = blocks.map(({ key }) => key);
    const asked = this.inTurn(async () => {
      const ids = await Promise.all(keys.map((key) => this.saved(key)));
      made = await this.send(
        blocks.flatMap(({ change }, at) => {
          const id = ids[at];
          return id === undefined ? [] : [{ ...change, ...named(keys[at], id) }];
        }),
      );
    });
    const turn = (way: 'before' | 'after') => (): void => {
      void this.inTurn(async () => {
        const states = made?.[way] ?? [];
        // Each brick as it is known now: one deleted and made again has another id
        const ids = await Promise.all(keys.map((key) => this.saved(this.host.resolve(key))));
        await this.send(
          states.flatMap((state, at) => {
            const id = ids[at];
            return id === undefined ? [] : [{ state: state.state, ...named(keys[at], id) }];
          }),
        );
      }).catch(this.refused);
    };
    const [first] = blocks;
    const withBrick =
      blocks.length === 1 &&
      (first?.change.input !== undefined || first?.change.calculation !== undefined) &&
      !isArrowKey(first.key) &&
      !this.of(first.key) &&
      this.host.madeLast(first.key);

    if (!withBrick) {
      this.host.record({ undo: turn('before'), redo: turn('after') });
    }

    try {
      await asked;
      return true;
    } catch (error) {
      for (const { key, change } of blocks) {
        // What was typed is not lost: it stays as a text
        if (change.was && change.input !== undefined) {
          this.host.show(key, change.was);
          this.host.write(key, change.input);
        }
      }

      this.refused(error);
      return false;
    }
  }

  readonly refused = (error: unknown): void => {
    const words = error instanceof Error ? error.message : 'This block was not kept.';
    this.host.notice(words.replace(/^blocks\[\d+\]: /u, ''));
  };

  /** Shows what the server wrote on bricks and arrows, before the page's next reading of the board. */
  shown(faces: readonly BlockFace[], labels: readonly ArrowFace[], seq?: number): void {
    for (const { brick, ...face } of faces) {
      this.host.show(keyOf(brick), face, seq);
    }

    for (const { arrow, text } of labels) {
      this.host.label(arrowKeyOf(arrow), text, seq);
    }
  }

  /**
   * attempt
   *
   * Args:    lines: what is being typed or dragged; live: whether the blocks of the board show it
   *          (a slider); told: given the results
   * Purpose: one request at a time, the last one asked wins; nothing is written
   */
  attempt(lines: readonly TrialLine[], live: boolean, told?: (tried: Tried) => void): void {
    const ask = (): void => {
      this.trying = true;
      // A box pressed is read first
      this.reads
        .then(() => tryBlocks(lines))
        .then(
          (tried) => {
            // A trial answered after the value was let go shows nothing
            if (live && !this.over) {
              for (const { brick, ...face } of tried.blocks) {
                const key = keyOf(brick);
                const fields = this.host.fieldsOf(key);

                if (fields && !this.tried.has(key)) {
                  const { text, rich = false, fill } = fields;
                  this.tried.set(key, { text, fill, rich });
                  this.host.hold(key);
                }

                // A box that says its number itself stays the text it is
                this.host.show(
                  key,
                  lineOfBrick(brick)?.block.plain === true ? face : { ...face, rich: true },
                );
              }

              for (const { arrow, text } of tried.labels) {
                const key = arrowKeyOf(arrow);
                const was = this.host.labelOf(key);

                if (was !== undefined && !this.triedLabels.has(key)) {
                  this.triedLabels.set(key, was);
                }

                this.host.label(key, text);
              }
            }

            told?.(tried);
          },
          () => undefined,
        )
        .finally(() => {
          this.trying = false;
          const next = this.next;
          this.next = undefined;
          next?.();
        });
    };

    this.over = false;

    if (this.trying) {
      this.next = ask;
    } else {
      ask();
    }
  }

  // Whether the value dragged was let go since the last trial was asked
  private over = true;

  /**
   * settle
   *
   * Args:    kept: whether the value tried is kept, once it is known: the server's answer then says what
   *          the blocks show
   * Purpose: the end of a drag; given up, the blocks show what they did
   */
  async settle(kept: boolean | Promise<boolean>): Promise<void> {
    const tried = [...this.tried];
    const labels = [...this.triedLabels];
    this.triedLabels.clear();
    this.over = true;
    this.next = undefined;
    this.tried.clear();
    const stays = await kept;

    for (const [key, fields] of tried) {
      if (!stays) {
        this.host.show(key, fields);
      }

      this.host.release(key);
    }

    for (const [key, text] of stays ? [] : labels) {
      this.host.label(key, text);
    }
  }

  // The boxes being read, for the trials that wait for them
  private reads: Promise<unknown> = Promise.resolve();

  /**
   * read
   *
   * Args:    keys: boxes whose text is a number, pressed or pointed at, or whose arrows arrive
   * Purpose: each is a value from now on, which formulas read. Nothing of it changes, so it is no step of the
   *          history; one that is no number after all stays a text, which the formula says
   */
  read(keys: readonly string[]): void {
    const wanted = keys.filter((key) => {
      const fields = this.of(key) || this.copyOf(key) ? undefined : this.host.fieldsOf(key);
      return fields !== undefined && mayCalculate(fields) && numberIn(fields) !== undefined;
    });

    if (wanted.length > 0) {
      this.reads = this.inTurn(async () => {
        const ids = await Promise.all(wanted.map((key) => this.saved(key)));
        await this.send(
          ids.flatMap((brick) => (brick === undefined ? [] : [{ brick, read: true as const }])),
        );
      }).catch(() => undefined);
    }
  }

  /**
   * linkOf
   *
   * Args:    key: a brick's; names: those a formula may read here (namesOn)
   * Returns: what a press on it writes in a formula, undefined when it holds no value: its line's name, a
   *          copy's first result, or a piece for a box whose text is a number
   */
  linkOf(key: string, names: ReadonlyMap<string, Variable>): string | undefined {
    const copy = this.copyOf(key);
    const line = copy ? copyLines(copy.id, 'result')[0] : this.of(key)?.line;

    if (line) {
      return linkText(line, names);
    }

    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);
    const id = this.host.idOf(key);
    const held = fields && mayCalculate(fields) && id !== undefined ? numberIn(fields) : undefined;

    return held && id !== undefined
      ? pieceOf('brick', id, held.title === '' ? held.value : held.title)
      : undefined;
  }

  /** What a box is worth, in words: its line's, else its own number. */
  valueOf(key: string): string | undefined {
    const copy = this.copyOf(key);
    const line = copy ? copyLines(copy.id, 'result')[0] : this.of(key)?.line;
    const fields = this.host.fieldsOf(key);
    return line ? (line.result?.text ?? line.input) : fields && numberIn(fields)?.value;
  }

  /** The title of a frame, that a function takes for all the values it holds. */
  frameOf(key: string): string | undefined {
    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);
    return fields?.shape === SHAPE_FRAME && fields.text.trim() !== ''
      ? firstLine(fields.text)
      : undefined;
  }

  /** The boxes whose arrows arrive at a block, each with what it writes in a formula: those with a value. */
  arriving(key: string, names: ReadonlyMap<string, Variable>): { key: string; link: string }[] {
    return this.host.arriving(key).flatMap((from) => {
      const link = this.linkOf(from, names);
      return link === undefined ? [] : [{ key: from, link }];
    });
  }

  /**
   * nearest
   *
   * Args:    from: a brick's key; way: an arrow key's; names: as linkOf's
   * Returns: the nearest box in view that way with a value, and what it writes; undefined for none
   */
  nearest(
    from: string,
    way: 'left' | 'right' | 'up' | 'down',
    names: ReadonlyMap<string, Variable>,
  ): { key: string; link: string } | undefined {
    const start = this.host.fieldsOf(from);
    const boxes = this.host.inView().flatMap((key) => {
      const fields = key === from || key === this.draft?.key ? undefined : this.host.fieldsOf(key);
      const link = fields && this.linkOf(key, names);
      return fields && link !== undefined ? [{ key, link, fields }] : [];
    });
    const at =
      start &&
      nearestBox(
        start,
        boxes.map(({ fields }) => fields),
        way,
      );

    return at === undefined ? undefined : boxes[at];
  }

  /** The title a brick may be given, "" for none yet; undefined for one that takes none. */
  titleIn(key: string): string | undefined {
    const fields = isArrowKey(key) ? undefined : this.host.fieldsOf(key);

    if (!fields || !TITLED_SHAPES.has(fields.shape) || this.copyOf(key)) {
      return undefined;
    }

    const shown = this.of(key);
    return shown && shown.block.plain !== true ? titleOfLine(shown.line) : boxContent(fields).title;
  }

  /** A brick given a title, or none with "": one step, and the formulas that read it follow. */
  entitle(key: string, title: string): void {
    const fields = this.host.fieldsOf(key);
    const shown = this.of(key);

    if (!fields || title.trim() === this.titleIn(key)) {
      return;
    }

    if (shown && shown.block.plain !== true) {
      void this.set([{ key, change: { name: title.trim() } }]);
    } else {
      this.host.write(key, withTitle(fields, title), true);
    }
  }

  /** The blocks' numbers written as this PC writes them; asked once as a board opens. */
  async spell(commas: boolean): Promise<void> {
    if (commas !== comma) {
      await writeNumbers(comma).catch(() => undefined);
    }
  }

  /**
   * give
   *
   * Args:    line: a value given; input: its new value; final: false while it is dragged
   * Purpose: the slider of an inspector: the blocks follow while it is dragged, one step once let go
   */
  give(line: Variable, given: string, final: boolean): void {
    const input = withLocal(given);

    if (!final) {
      this.attempt([{ id: line.id, input }], true);
      return;
    }

    if (input === inputOf(line)) {
      void this.settle(false);
      return;
    }

    const brick = line.blocks?.[0]?.brick;
    // A copy's input is its block's to change
    const copy = line.section === undefined ? undefined : boardSections.byId(line.section);

    if (copy?.copyOf !== undefined && copy.brick !== undefined) {
      void this.settle(
        this.set([{ key: keyOf(copy.brick), change: { inputs: { [line.id]: input } } }]),
      );
      return;
    }

    void this.settle(
      brick === undefined
        ? this.host.saveLine({ id: line.id, input }).then(
            () => true,
            (error: unknown) => {
              this.refused(error);
              return false;
            },
          )
        : this.set([{ key: keyOf(brick), change: { input } }]),
    );
  }

  // A set sent, what it answered kept and shown
  private async send(
    blocks: readonly (BlockChange | BlockState)[],
  ): Promise<{ before: BlockState[]; after: BlockState[] }> {
    const saved = await saveBlocks(blocks);
    keepLines(saved);
    this.shown(saved.changed, saved.labels, saved.seq);
    this.host.refresh();
    return saved;
  }

  // A brick's id, waited for while it is being saved
  private async saved(key: string): Promise<number | undefined> {
    for (let waited = 0; waited < SAVE_WAIT_MS; waited += SAVE_LOOK_MS) {
      const id = this.host.idOf(this.host.resolve(key));

      if (id !== undefined) {
        return id;
      }

      await new Promise((done) => {
        setTimeout(done, SAVE_LOOK_MS);
      });
    }

    throw new Error('This block was not kept: the server does not answer.');
  }

  // What the server is asked, one at a time and in the order it was asked
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const asked = this.queue.then(work);
    this.queue = asked.catch(() => undefined);
    return asked;
  }
}
