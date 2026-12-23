// What the blocks show while something is tried (docs/specs/formulas.md, step 3; formulas-for-people.md, items 15 and
// 50): a formula typed, a slider dragged and let go, and a text that may be a formula. Apart from the desk
// (blocks.ts), which the whiteboard's first script carries: this comes with the editor and the inspector.
import type { BrickFields } from '@applied/contracts/change';
import { tryBlocks, type TrialLine, type Tried } from '../api/block-trials.js';
import { withLocal } from '../api/typed-numbers.js';
import type { Variable } from '../api/variables.js';
import { arrowKeyOf, isArrowKey } from './arrows.js';
import { lineOfBrick, mayCalculate, NEW_LINE, type BlockDesk } from './blocks.js';
import { withTitle } from './box-titles.js';
import { numberIn } from './box-values.js';
import { boardSections, inputOf } from './lines.js';
import { keyOf } from './live-layer.js';

const OPERATION = /=.*[-+*/×·÷^(\u2212]/u;
// A letter of a formula, its index after it: words nobody has made are a sentence's
const LETTER =
  /^(?:\p{L}|\p{Lu}\p{Ll}?|[\p{Script=Greek}]+|alpha|beta|gamma|delta|epsilon|eta|theta|lambda|mu|nu|rho|sigma|tau|phi|omega)(?:_[\p{L}\p{N}]+)?$/u;
// A sign a formula alone is written with
const SIGNED = /\b(?:vec|hat|grad|div|curl|lim|int)\(|\bd\/d\p{L}\b/u;

/**
 * readTitle
 *
 * Args:    desk: the blocks' desk; key: a box whose text was just typed; text: that text
 * Purpose: "Width = 12" gives it the title Width, and "Area = 12 * 3" makes it a formula with the title
 *          Area, when the engine can calculate it; any other text stays one
 */
export async function readTitle(desk: BlockDesk, key: string, text: string): Promise<void> {
  const fields = isArrowKey(key) ? undefined : desk.host.fieldsOf(key);

  if (fields?.text !== text || !mayCalculate(fields)) {
    return;
  }

  const held = numberIn(fields);

  if (held) {
    desk.host.write(key, withTitle({ text: held.value }, held.title), true);
    return;
  }

  if (!desk.ready || !OPERATION.test(text)) {
    return;
  }

  const { results } = await tryBlocks([
    { id: NEW_LINE, input: text, home: desk.host.page(), fill: true },
  ]);
  const result = results.get(NEW_LINE);
  const reads =
    result?.number !== undefined ||
    (result?.written === true && SIGNED.test(text)) ||
    (result?.letters?.every((letter) => LETTER.test(letter)) ?? false);

  if (reads && desk.host.fieldsOf(key)?.text === text) {
    const { rich = false } = fields;
    await desk.set([{ key, change: { input: text, was: { text, rich } } }], { fill: true });
  }
}

/**
 * BlockTrials
 *
 * Usage:  the trials of a board's blocks (trialsOf): attempt while a value moves, settle when it is let go.
 */
class BlockTrials {
  // The trial in flight, and the one to ask after it: the last wins
  private trying = false;
  private next: (() => void) | undefined;
  // What the bricks a trial shows otherwise were, by key
  private readonly tried = new Map<string, Partial<BrickFields>>();
  // And the labels of the arrows
  private readonly triedLabels = new Map<string, string>();

  constructor(private readonly desk: BlockDesk) {}

  /**
   * attempt
   *
   * Args:    lines: what is being typed or dragged; live: whether the blocks of the board show it
   *          (a slider); told: given the results; dressed: a text the server wrote as it is to be shown (a surface
   *          entered, turned by the page)
   * Purpose: one request at a time, the last one asked wins; nothing is written
   */
  attempt(
    lines: readonly TrialLine[],
    live: boolean,
    told?: (tried: Tried) => void,
    dressed?: (key: string, text: string) => string,
  ): void {
    const ask = (): void => {
      this.trying = true;
      // A box pressed is read first. Looked for once the press is done: it writes the formula, which is tried
      // at once, then has the box read
      Promise.resolve()
        .then(() => this.desk.reads)
        .then(() => tryBlocks(lines))
        .then(
          (tried) => {
            // A trial answered after the value was let go shows nothing
            if (live && !this.over) {
              for (const { brick, ...face } of tried.blocks) {
                const key = keyOf(brick);
                this.take(key);

                if (dressed) {
                  face.text = dressed(key, face.text);
                }

                // A box that says its number itself stays the text it is
                this.desk.host.show(
                  key,
                  lineOfBrick(brick)?.block.plain === true ? face : { ...face, rich: true },
                );
              }

              for (const { arrow, text } of tried.labels) {
                const key = arrowKeyOf(arrow);
                const was = this.desk.host.labelOf(key);

                if (was !== undefined && !this.triedLabels.has(key)) {
                  this.triedLabels.set(key, was);
                }

                this.desk.host.label(key, text);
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

  /**
   * draw
   *
   * Args:    key: a block's; text: what it shows from now on, by the page alone
   * Purpose: a surface turned under the hand: nothing is asked nor written until it is settled
   */
  draw(key: string, text: string): void {
    this.take(key);
    this.desk.host.show(key, { text });
  }

  // What a block shows kept, before it shows something else
  private take(key: string): void {
    // One name for a block: the page may know it by the reference it was made by, and the server by its number
    const id = this.desk.idOf(key);
    const name = id === undefined ? key : keyOf(id);
    const fields = this.desk.host.fieldsOf(name);

    if (fields && !this.tried.has(name)) {
      const { text, rich = false, fill } = fields;
      this.tried.set(name, { text, fill, rich });
      this.desk.host.hold(name);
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
    // Given up, at once: a surface entered again meanwhile would be put back as it was before
    const stays = kept === false ? false : await kept;

    for (const [key, fields] of tried) {
      if (!stays) {
        this.desk.host.show(key, fields);
      }

      this.desk.host.release(key);
    }

    for (const [key, text] of stays ? [] : labels) {
      this.desk.host.label(key, text);
    }
  }

  /**
   * give
   *
   * Args:    line: a value given; input: its new value; final: false while it is dragged
   * Returns: once the value let go is kept, or given up; at once while it is dragged
   * Purpose: the slider of an inspector: the blocks follow while it is dragged, one step once let go
   */
  async give(line: Variable, given: string, final: boolean): Promise<void> {
    const input = withLocal(given);

    if (!final) {
      this.attempt([{ id: line.id, input }], true);
      return;
    }

    if (input === inputOf(line)) {
      await this.settle(false);
      return;
    }

    const brick = line.blocks?.[0]?.brick;
    // A copy's input is its block's to change
    const copy = line.section === undefined ? undefined : boardSections.byId(line.section);

    if (copy?.copyOf !== undefined && copy.brick !== undefined) {
      await this.settle(
        this.desk.set([{ key: keyOf(copy.brick), change: { inputs: { [line.id]: input } } }]),
      );
      return;
    }

    await this.settle(
      brick === undefined
        ? this.desk.host.saveLine({ id: line.id, input }).then(
            () => true,
            (error: unknown) => {
              this.desk.refused(error);
              return false;
            },
          )
        : this.desk.set([{ key: keyOf(brick), change: { input } }]),
    );
  }
}

const boards = new WeakMap<BlockDesk, BlockTrials>();

/**
 * trialsOf
 *
 * Args:    desk: a board's
 * Returns: its trials, the same at each call: one request at a time for the whole board
 */
export function trialsOf(desk: BlockDesk): BlockTrials {
  const trials = boards.get(desk) ?? new BlockTrials(desk);
  boards.set(desk, trials);
  return trials;
}
