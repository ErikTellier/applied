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
  asSent,
  saveBlocks,
  type ArrowFace,
  type BlockChange,
  type BlockFace,
  type BlockState,
  type SavedBlocks,
} from '../api/blocks.js';
import type { LeavingBlock } from '../api/client.js';
import type { VariableSection } from '../api/lines.js';
import { comma } from '../api/typed-numbers.js';
import {
  saveVariables,
  type LineBlock,
  type Variable,
  type VariableChange,
} from '../api/variables.js';
import { arrowKeyOf, isArrowKey } from './arrows.js';
import { boxContent, numberIn } from './box-values.js';
import type { Keeping } from './change-queue.js';
import type { Undoable } from './history.js';
import { firstLine } from './first-line.js';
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
import { draws } from './plot-code.js';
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
  among?: Among;
}

/**
 * Among
 *
 * Usage:  a formula typed among the words of a text (docs/specs/formulas-for-people.md, item 35): the one it takes
 *         the place of (`of`), or the words selected (`typed`); `opened` as its editor is there: what was typed before that,
 *         and whether Enter ended it, undefined when Escape gave it up; where the caret is, on the board's element, under its line and over it; what is told once the keyboard is
 *         the text's again, and what puts it in the text, "" for none.
 */
export interface Among {
  of?: number;
  /** The line of that one, once read. */
  line?: number;
  typed?: string;
  opened: () => { typed: string; ended: boolean } | undefined;
  place: () => { x: number; y: number; top: number } | undefined;
  ended: () => void;
  put: (text: string) => void;
}

/**
 * BlocksHost
 *
 * Usage:  what the blocks need of the board: the page shown, a brick's fields, its id once saved and its
 * key as it is known now; a brick shown otherwise than it is saved, and kept drawn so (hold, release); the
 * history, and whether its last step drew a brick; a brick deleted, or given a text; the bricks whose arrows
 * arrive at one, and those in view; an arrow's label, and
 * one shown; a box as a brick made at its right with an arrow to it, selected, one step, of at least the sides given, and seen
 * whole again once it has the size of its result; a box drawn at a point of the board's element, selected; the brick under a point of the window;
 * the bricks selected; a line shown, wherever it is; a line no block here shows changed; a message shown;
 * the open text closed, one opened; boxes drawn at places from a point of the window, erased and drawn
 * again, outside of the history, which the caller keeps; the variables page the constants go to, made when
 * the project has none; boxes drawn at places of the board, left out of the history and of the selection; an object removed by its empty text made again; the last step of the
 * history, to know whether anything was done since.
 */
export interface BlocksHost {
  page: () => number;
  fieldsOf: (key: string) => BrickFields | undefined;
  idOf: (key: string) => number | undefined;
  /** How many changes of the board are not saved yet. */
  pending: () => number;
  /** An object the server is about to write: its changes saved before, or after, never across. */
  keep: (key: string) => Keeping;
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
  beside: (key: string, least?: { width: number; height: number }) => string | undefined;
  reveal: (key: string) => void;
  draw: (point: { x: number; y: number }) => string | undefined;
  drawBoxes: (
    point: { x: number; y: number },
    places: readonly { x: number; y: number }[],
  ) => string[] | undefined;
  drawAt: (places: readonly { x: number; y: number }[]) => string[] | undefined;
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

/**
 * Letters
 *
 * Usage:  the boxes of values to fill, made or taken away with a formula: their keys when they were, what
 *         they are, their names, and the value each starts with when it is not left to fill.
 */
export interface Letters {
  keys: readonly string[];
  fields: readonly BrickFields[];
  names: readonly string[];
  start?: string | undefined;
}

// A change of blocks asked for and not sent yet, by their objects' keys, with what lets those kept for it go
interface Unsent {
  blocks: readonly { key: string; change: Omit<BlockChange, 'brick' | 'arrow'> }[];
  kept: readonly Keeping[];
}

// The code of the boxes formulas make by themselves, fetched the first time one does
const boxes = () => import('./block-boxes.js');

// A text that may give a title to what follows it: a few words, "=", then something on the same line
const NAMED = /^\p{L}[^=<>\n]{0,40}=[^=\n]+$/u;

// How long a brick just drawn is waited for until the server numbers it
const SAVE_WAIT_MS = 15_000;
const SAVE_LOOK_MS = 30;
const NO_ANSWER = 'This block was not kept: the server does not answer.';

// Changes being saved, waited for no longer than that
async function answered(saved: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      saved,
      new Promise((_, refuse) => {
        timer = setTimeout(() => {
          refuse(new Error(NO_ANSWER));
        }, SAVE_WAIT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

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

// What was typed among the words, as words
const asWords = (draft: BlockDraft): string => draft.input.replace(/^\s*=\s*/u, '');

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
  // What Escape gave up, with the brick it was typed in and the history's last step then: Ctrl+Z right
  // after gives it back
  private dropped:
    { draft: BlockDraft; fields: BrickFields | undefined; step: unknown } | undefined;
  // What the next block to open is opened with: "=" pressed on it, or what Escape gave up
  private opening: BlockDraft | string | undefined;
  // The formulas sent and not answered yet, by their object: opened again before that, one is what was typed
  private readonly sent = new Map<string, BlockDraft>();
  // The formulas that draw, sent and not answered yet, by their object: what is asked of it waits for its plot
  private readonly drawing = new Map<string, Promise<unknown>>();
  // The changes that wait for their turn, for their object to be saved or for its changes to be, in the order asked
  private readonly unsent = new Set<Unsent>();
  // The formulas among the words of a text ended, and not in it yet
  private readonly wording = new Map<Among, BlockDraft>();
  /** The calculation in hand: a copy of it is placed by each press on the board, until Escape. */
  placing: VariableSection | undefined;
  /** The lines of a variables page in hand, put down whole by one press. */
  taking: readonly Variable[] | undefined;
  // Whether they leave their page for the whiteboard, or are shown there
  private moving = false;

  constructor(readonly host: BlocksHost) {}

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

  /** The block whose plot is entered (docs/specs/plots-and-algebra.md, item 14). */
  entered: string | undefined;

  /** A block's plot entered: its axes are zoomed and panned. */
  enter(key: string): void {
    this.entered = key;
    this.tell();
  }

  /** What a plot being made waits for: its formula's answer, never refused; undefined for any other object. */
  drawn(key: string): Promise<unknown> | undefined {
    const id = this.host.idOf(key);

    for (const [sent, answer] of this.drawing) {
      if (sent === key || (id !== undefined && this.host.idOf(sent) === id)) {
        return answer;
      }
    }

    return undefined;
  }

  /** The plot entered left. */
  leave(): void {
    if (this.entered !== undefined) {
      this.entered = undefined;
      this.tell();
    }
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

  /** Lines of a variables page taken in hand, for a whiteboard: shown there, or moved there. */
  startTaking(lines: readonly Variable[], move = false): void {
    this.placing = undefined;
    this.moving = move;
    this.taking = lines.length === 0 ? undefined : lines;
    this.tell();
  }

  /** A press on the board with a calculation in hand: a box there, showing a copy of it. */
  placeAt(point: { x: number; y: number }): void {
    if (this.taking) {
      const lines = this.taking;
      const move = this.moving;
      this.startTaking([]);
      void boxes()
        .then((code) => {
          // No room, or no page to put them on: still in hand
          if (!code.putDown(this, this.host, lines, point, move)) {
            this.startTaking(lines, move);
          }
        })
        .catch(this.refused);
      return;
    }

    const of = this.placing;
    const key = of && this.host.draw(point);

    if (of && key !== undefined) {
      void this.set([{ key, change: { calculation: of.id, was: { text: '', rich: false } } }]);
    }
  }

  /** "Make it a constant": the lines of bricks put on a variables page (block-boxes.ts). */
  async makeConstant(keys: readonly string[]): Promise<void> {
    await boxes()
      .then((code) => code.makeConstant(this, this.host, keys))
      .catch(this.refused);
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

  /** A text just typed in a box, which may be a title and a value, or a formula (block-trials.ts). */
  async readTitle(key: string, text: string): Promise<void> {
    if (!isArrowKey(key) && NAMED.test(text)) {
      await import('./block-trials.js')
        .then((code) => code.readTitle(this, key, text))
        .catch(this.refused);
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

  /** The editor of a formula among the words of a text, open over it (text-trials.ts). */
  async openAmong(key: string, among: Among): Promise<void> {
    try {
      await this.prepare();
      const { amongDraft } = await import('./among-words.js');
      const draft = await amongDraft(key, among);
      // A formula just typed beside it, or a value just given, is read once it is kept
      this.reads = this.inTurn(() => this.textsKept());
      const ahead = among.opened();

      // Given up before it opened
      if (!ahead) {
        among.ended();
        return;
      }

      this.draft = { ...draft, input: draft.input + ahead.typed };
      this.tell();

      if (ahead.ended) {
        this.finish();
      }
    } catch (error) {
      among.ended();
      this.refused(error);
    }
  }

  /** The text closed while one of its formulas is typed: it is kept. */
  closeAmong(): void {
    if (this.draft?.among) {
      this.endAmong(this.draft, this.draft.among);
    }
  }

  // What was typed among the words put there, or given up
  private endAmong(draft: BlockDraft, among: Among, kept = true): void {
    this.draft = undefined;
    this.tell();
    among.ended();

    if (kept) {
      this.wording.set(among, draft);
      void this.inTurn(async () => {
        const { amongText } = await import('./among-words.js');
        await this.textsKept();
        const text = await amongText(draft, among, this.host.page());

        // The page about to go: put there already
        if (this.wording.delete(among) && text !== undefined) {
          among.put(text);
        }
      }).catch((error: unknown) => {
        // Not lost: it stays as words
        if (this.wording.delete(among)) {
          among.put(asWords(draft));
          this.refused(error);
        }
      });
    }
  }

  // One of them as the page goes, which has no time to have it made: a new one stays as words, one there already has its
  // line changed
  private leaveAmong(draft: BlockDraft, among: Among): void {
    if (among.line !== undefined && !emptied(draft)) {
      // "= Area = 12 * 3": the title typed with it, apart
      const typed = typedOf(draft).replace(/^=\s*/u, '');
      const [, title, rest] = /^(\p{L}[^=<>\n]{0,40}?)\s*=\s*([^=\n]+)$/u.exec(typed) ?? [];
      const unit = draft.unit.trim();
      saveVariables([
        {
          id: among.line,
          input: `= ${rest ?? typed}`,
          unit: unit === '' ? null : unit,
          loose: draft.loose,
          ...(title === undefined || (draft.line && title === nameOf(draft.line))
            ? {}
            : { line: title }),
        },
      ]).catch(() => undefined);
    } else if (among.of === undefined && !emptied(draft)) {
      among.put(asWords(draft));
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

    if (draft.among) {
      this.endAmong(draft, draft.among, false);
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

  /**
   * finish
   *
   * Args:    next: the block opened after it (Enter in a value to fill goes to the next one)
   * Purpose: the editor closed by its keys: the selection closes the text, which keeps it
   */
  finish(next?: string): void {
    const draft = this.draft;

    if (draft?.among) {
      this.closeAmong();
      return;
    }

    // "=" alone in a free text made for it: empty again, so that it goes as it closes
    if (draft && !isArrowKey(draft.key) && !draft.copy && !draft.line && emptied(draft)) {
      this.host.show(draft.key, draft.was);
    }

    this.host.close();

    if (next !== undefined) {
      this.host.open(next);
    }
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

    if (draft.among) {
      this.closeAmong();
      return;
    }

    this.draft = undefined;
    this.tell();
    this.keep(this.answered(draft));
  }

  /** The formulas not sent yet, the one being typed with them, as the page's last request would hold them (leaving.ts). */
  unsaved(): LeavingBlock[] {
    const { draft } = this;
    const typed =
      draft && !draft.among
        ? [
            {
              key: draft.key,
              change: draft.copy
                ? { inputs: draft.copy.inputs }
                : { input: draft.input, name: draft.name, was: draft.was },
            },
          ]
        : [];
    return [...[...this.unsent].flatMap(({ blocks }) => blocks), ...typed].map(
      ({ key, change }) => ({ ...asSent(change), ...this.namedNow(key) }),
    );
  }

  /**
   * goWith
   *
   * Returns: the formulas not sent yet, the one being typed kept with them, in the order they were typed, for the page's
   *          last request
   * Purpose: the page goes, and gets no more answers: nothing here is sent after that, nor twice
   */
  goWith(): LeavingBlock[] {
    const { draft } = this;

    if (draft?.among) {
      this.draft = undefined;
      this.tell();
      draft.among.ended();
      this.wording.set(draft.among, draft);
    } else {
      this.close();
    }

    for (const [among, typed] of this.wording) {
      this.leaveAmong(typed, among);
    }

    this.wording.clear();
    const left = this.unsaved();

    // The changes their objects had since go before them, in the same request
    for (const { kept } of this.unsent) {
      for (const { free } of kept) {
        free();
      }
    }

    this.unsent.clear();
    return left;
  }

  // An object as that request names it: by its id, by its reference while the page does not know it
  private namedNow(of: string): Pick<LeavingBlock, 'brick' | 'arrow' | 'ref' | 'kind'> {
    const key = this.host.resolve(of);
    const id = this.host.idOf(key);
    return id !== undefined
      ? named(key, id)
      : isArrowKey(key)
        ? { ref: key, kind: 'arrow' }
        : { ref: key };
  }

  // A draft opened again before its line was answered, with that line when it came since
  private answered(draft: BlockDraft): BlockDraft {
    const shown = draft.line || draft.copy || draft.among ? undefined : this.of(draft.key);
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
      const sent = this.set(
        [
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
        ],
        { fill: true },
      );
      void sent.finally(() => {
        if (this.sent.get(key) === draft) {
          this.sent.delete(key);
        }
      });
      return;
    }

    // A value to fill left so is still one
    if (empty && line.empty !== true) {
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
      void this.set([{ key, change }], { fill: true });
    }
  }

  /** The inspector's "Only written" (block-boxes.ts). */
  writeOnly(key: string, on: boolean): void {
    void boxes()
      .then((code) => {
        code.writeOnly(this, this.host, key, on);
      })
      .catch(this.refused);
  }

  /**
   * set
   *
   * Args:    blocks: bricks' or arrows' keys, each with its change; fill: whether the letters nobody has made
   *          become boxes to fill; drops: the boxes of such letters taken away
   * Returns: once the server answered, whether it kept them; a refusal is said on the board and changes
   *          nothing
   * Purpose: one step of the page's history, whatever the number of blocks. A block made with the brick
   *          just drawn is the same step: undone with it, and given back with it
   */
  async set(
    blocks: readonly { key: string; change: Omit<BlockChange, 'brick' | 'arrow'> }[],
    { fill = false, drops }: { fill?: boolean; drops?: Letters } = {},
  ): Promise<boolean> {
    let made: { before: BlockState[]; after: BlockState[] } | undefined;
    let letters: Letters | undefined;
    const keys = blocks.map(({ key }) => key);
    const unsent: Unsent = { blocks, kept: [] };
    this.unsent.add(unsent);
    const asked = this.inTurn(async () => {
      const ids = await Promise.all(keys.map((key) => this.saved(key)));
      // The texts just written first: the formula may read them
      await this.textsKept();
      const saved = await this.send(
        blocks.flatMap(({ change }, at) => {
          const id = ids[at];
          return id === undefined ? [] : [{ ...change, ...named(keys[at], id) }];
        }),
        fill,
        unsent,
      );
      made = saved;
      await this.erase(drops);
      const [wanted] = saved.missing;
      letters = wanted && (await (await boxes()).makeLetters(this, this.host, wanted));
    });
    const turn = (way: 'before' | 'after') => (): void => {
      void this.inTurn(async () => {
        if (way === 'before') {
          await this.erase(letters);
        }

        const states = made?.[way] ?? [];
        // Each brick as it is known now: one deleted and made again has another id
        const ids = await Promise.all(keys.map((key) => this.saved(this.host.resolve(key))));
        await this.send(
          states.flatMap((state, at) => {
            const id = ids[at];
            return id === undefined ? [] : [{ state: state.state, ...named(keys[at], id) }];
          }),
        );

        if (way === 'after') {
          await this.erase(drops);
        }

        const back = way === 'before' ? drops : letters;

        if (back && back.keys.length > 0) {
          await (await boxes()).remake(this, this.host, back);
        }
      }).catch(this.refused);
    };
    const [first] = blocks;

    if (first && draws(first.change.input)) {
      const { key } = first;
      const answer = asked
        .catch(() => undefined)
        .then(() => {
          if (this.drawing.get(key) === answer) {
            this.drawing.delete(key);
          }
        });
      this.drawing.set(key, answer);
    }

    const withBrick =
      blocks.length === 1 &&
      (first?.change.input !== undefined || first?.change.calculation !== undefined) &&
      !isArrowKey(first.key) &&
      !this.of(first.key) &&
      this.host.madeLast(first.key);

    const step = { undo: turn('before'), redo: turn('after') };

    if (!withBrick) {
      this.host.record(step);
    }

    try {
      await asked;

      // The letters are a step of their own after the brick's, which knows nothing of them
      if (withBrick && letters) {
        this.host.record(step);
      }

      // Those of a plot have a value: it stays selected, their sliders under it
      if (first && letters && letters.start === undefined) {
        (await boxes()).fillFirst(this, this.host, first.key, letters);
      }

      return true;
    } catch (error) {
      this.unsent.delete(unsent);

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

  private async erase(letters: Letters | undefined): Promise<void> {
    if (letters && letters.keys.length > 0) {
      (await boxes()).erase(this.host, letters);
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

  // The boxes being read, for the trials that wait for them
  reads: Promise<unknown> = Promise.resolve();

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
      const unsent: Unsent = {
        blocks: wanted.map((key) => ({ key, change: { read: true } })),
        kept: [],
      };
      this.unsent.add(unsent);
      this.reads = this.inTurn(async () => {
        const ids = await Promise.all(wanted.map((key) => this.saved(key)));
        await this.send(
          ids.flatMap((brick) => (brick === undefined ? [] : [{ brick, read: true as const }])),
          false,
          unsent,
        );
      }).catch(() => {
        this.unsent.delete(unsent);
      });
    }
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

  /** The blocks' numbers written as this PC writes them; asked once as a board opens. */
  async spell(commas: boolean): Promise<void> {
    if (commas !== comma) {
      await import('../api/block-trials.js')
        .then((api) => api.writeNumbers(comma))
        .catch(() => undefined);
    }
  }

  // A set sent, what it answered kept and shown. The changes its objects had before are saved first, and
  // those made meanwhile after its answer: the page sends an object whole, which would undo what the server
  // wrote in it, its size with it
  async send(
    blocks: readonly (BlockChange | BlockState)[],
    fill = false,
    unsent?: Unsent,
  ): Promise<SavedBlocks> {
    const keys = new Set(
      blocks.flatMap(({ brick, arrow }) =>
        brick !== undefined ? [keyOf(brick)] : arrow !== undefined ? [arrowKeyOf(arrow)] : [],
      ),
    );
    const kept = [...keys].map((key) => this.host.keep(key));

    if (unsent) {
      unsent.kept = kept;
    }

    try {
      await answered(Promise.all(kept.map(({ ready }) => ready)));

      // The page's last request had it: the page goes, and nothing waits for this any more
      if (unsent && !this.unsent.delete(unsent)) {
        return await new Promise<never>(() => undefined);
      }

      const saved = await saveBlocks(blocks, fill);
      keepLines(saved);
      this.shown(saved.changed, saved.labels, saved.seq);
      this.host.refresh();
      return saved;
    } finally {
      for (const { free } of kept) {
        free();
      }
    }
  }

  // A brick's id, waited for while it is being saved
  async saved(key: string): Promise<number | undefined> {
    for (let waited = 0; waited < SAVE_WAIT_MS; waited += SAVE_LOOK_MS) {
      const id = this.host.idOf(this.host.resolve(key));

      if (id !== undefined) {
        return id;
      }

      await new Promise((done) => {
        setTimeout(done, SAVE_LOOK_MS);
      });
    }

    throw new Error(NO_ANSWER);
  }

  // The changes of the board being saved, waited for: the server has the lines of the texts that it has. Past the wait, what
  // is asked of it answers for itself
  private async textsKept(): Promise<void> {
    for (let waited = 0; waited < SAVE_WAIT_MS && this.host.pending() > 0;) {
      await new Promise((done) => {
        setTimeout(done, SAVE_LOOK_MS);
      });
      waited += SAVE_LOOK_MS;
    }
  }

  // What the server is asked, one at a time and in the order it was asked
  inTurn<T>(work: () => Promise<T>): Promise<T> {
    const asked = this.queue.then(work);
    this.queue = asked.catch(() => undefined);
    return asked;
  }
}
