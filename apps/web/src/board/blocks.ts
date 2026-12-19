// The blocks that calculate on the page (docs/specs/formulas.md, step 3): the one being typed, what is
// tried while a formula is typed or a slider dragged, and each change sent to the server as one step of
// the page's history, taken back by the state the server answered. The server writes what a block shows;
// its answer is shown at once, before the page's next reading of the board.
//
// Kept small and apart from PixiJS and React: the whiteboard's first script carries it, the editor's and
// the inspector's code come after.
import { SHAPE_CARD, SHAPE_FRAME, SHAPE_TEXT } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  saveBlocks,
  tryBlocks,
  type ArrowFace,
  type BlockChange,
  type BlockFace,
  type BlockState,
  type Tried,
} from '../api/blocks.js';
import type { VariableSection } from '../api/lines.js';
import type { LineBlock, Variable, VariableChange } from '../api/variables.js';
import { arrowKeyOf, isArrowKey } from './arrows.js';
import type { Undoable } from './history.js';
import { firstLine } from './first-line.js';
import { boardArrows, boardSections, inputOf, keepLines } from './lines.js';
import { keyOf } from './live-layer.js';
import { boardVariables } from './variables.js';

/** The id a line not made yet is tried under. */
export const NEW_LINE = -1;

/**
 * BlockDraft
 *
 * Usage:  the block being typed: its brick's key, the line it shows (none for a new one), its name and
 * its value or formula as typed, and the brick's text before. Of a copy of a calculation: its section,
 * and the inputs typed, by their lines. An arrow's label has no name: its key says it is one.
 */
export interface BlockDraft {
  key: string;
  line: Variable | undefined;
  name: string;
  input: string;
  was: { text: string; rich: boolean };
  copy?: { section: VariableSection; inputs: Record<string, string> };
}

/**
 * BlocksHost
 *
 * Usage:  what the blocks need of the board: the page shown, a brick's fields, its id once saved and its
 * key as it is known now; a brick shown otherwise than it is saved, and kept drawn so (hold, release); the
 * history, and whether its last step drew a brick; a brick deleted, or given a text; an arrow's label, and
 * one shown; a box drawn at a point of the board's element, selected; the brick under a point of the window;
 * the bricks selected; a line shown, wherever it is; a line no block here shows changed; a message shown;
 * the open text closed, one opened; an object removed by its empty text made again; the last step of the
 * history, to know whether anything was done since.
 */
export interface BlocksHost {
  page: () => number;
  fieldsOf: (key: string) => BrickFields | undefined;
  idOf: (key: string) => number | undefined;
  resolve: (key: string) => string;
  show: (key: string, fields: Partial<BrickFields>, seq?: number) => void;
  record: (step: Undoable) => void;
  madeLast: (key: string) => boolean;
  remove: (key: string) => void;
  write: (key: string, text: string) => void;
  labelOf: (key: string) => string | undefined;
  label: (key: string, text: string, seq?: number) => void;
  draw: (point: { x: number; y: number }) => string | undefined;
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

/**
 * freeBlockName
 *
 * Args:    home: a page; lines: the project's variables
 * Returns: the first "Block n" the page has not, as the server names a block
 */
export function freeBlockName(home: number, lines: readonly Variable[]): string {
  const names = new Set(lines.filter((line) => line.home === home).map((line) => line.name));
  let at = 1;

  while (names.has(`Block ${String(at)}`)) {
    at += 1;
  }

  return `Block ${String(at)}`;
}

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
  /** The calculation in hand: a copy of it is placed by each press on the board, until Escape. */
  placing: VariableSection | undefined;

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
    return copy?.title ?? line?.line ?? line?.name ?? (firstLine(text).trim() || 'a block');
  };

  /** The calculation in hand, for a component (useSyncExternalStore). */
  readonly inHand = (): VariableSection | undefined => this.placing;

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
    this.tell();
  }

  /** A press on the board with a calculation in hand: a box there, showing a copy of it. */
  placeAt(point: { x: number; y: number }): void {
    const of = this.placing;
    const key = of && this.host.draw(point);

    if (of && key !== undefined) {
      void this.set([{ key, change: { calculation: of.id, was: { text: '', rich: false } } }]);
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
    const known = this.of(key);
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
        was: { text, rich },
        copy: { section: copy, inputs: {} },
      };
      this.tell();
      return true;
    }

    if (!fields || (!known && (typed === undefined || !this.ready)) || !mayCalculate(fields)) {
      return false;
    }

    this.draft = {
      key,
      line: known?.line,
      name: known
        ? (known.line.line ?? known.line.name)
        : freeBlockName(this.host.page(), boardVariables.all()),
      input: known ? (this.startsWith(key) ?? inputOf(known.line)) : (typed ?? '='),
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
  type(change: Partial<Pick<BlockDraft, 'name' | 'input' | 'copy'>>): void {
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
    const { draft } = this;

    if (!draft) {
      this.host.close();
      return;
    }

    const brick = isArrowKey(draft.key) ? undefined : this.host.fieldsOf(draft.key);
    const changed = draft.copy
      ? Object.keys(draft.copy.inputs).length > 0
      : !emptied(draft) && draft.input !== (draft.line ? inputOf(draft.line) : '');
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
    this.keep(draft);
  }

  /**
   * keep
   *
   * Args:    draft: what was typed over a block
   * Purpose: the block made, changed, or a plain text again when its formula was emptied
   */
  keep(draft: BlockDraft): void {
    const { key, line } = draft;
    const input = draft.input.trim();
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

      void this.set([{ key, change: { input, ...(name ? { name } : {}), was: draft.was } }]);
      return;
    }

    if (empty) {
      void this.set([{ key, change: { off: true, text: '' } }]);
      return;
    }

    const change: Omit<BlockChange, 'brick'> = {
      ...(input === inputOf(line).trim() ? {} : { input }),
      ...(name === '' || name === (line.line ?? line.name) ? {} : { name }),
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
  attempt(
    lines: readonly { id: number; input: string; home?: number }[],
    live: boolean,
    told?: (tried: Tried) => void,
  ): void {
    const ask = (): void => {
      this.trying = true;
      tryBlocks(lines)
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

                this.host.show(key, { ...face, rich: true });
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

  /**
   * give
   *
   * Args:    line: a value given; input: its new value; final: false while it is dragged
   * Purpose: the slider of an inspector: the blocks follow while it is dragged, one step once let go
   */
  give(line: Variable, input: string, final: boolean): void {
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
