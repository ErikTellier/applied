// What the blocks would show, asked of the server and nothing written (docs/specs/formulas.md, step 3): while a
// formula is typed, or a slider dragged. Apart from blocks.ts, which the whiteboard's first script carries.
import { facesOf, labelsOf, post, type ArrowFace, type BlockFace } from './blocks.js';
import { isRecord, parseResult, type LineResult, type PlotSight } from './lines.js';
import { withPoints } from './typed-numbers.js';

/**
 * Tried
 *
 * Usage:  a trial's answer: the results by line, and what the blocks and the arrows that show them would.
 */
export interface Tried {
  results: Map<number, LineResult>;
  blocks: BlockFace[];
  labels: ArrowFace[];
}

/**
 * TrialLine
 *
 * Usage:  a line tried: see tryBlocks; `unit`, `loose` and `written` as a change of it would set them;
 * `view` what its plot shows; `fill` when the letters nobody has made would become values to fill; `words` for one among the words of a text.
 */
export interface TrialLine {
  id: number;
  input: string;
  home?: number;
  brick?: number;
  unit?: string | null;
  loose?: boolean;
  written?: boolean;
  fill?: boolean;
  words?: boolean;
  view?: PlotSight;
}

/**
 * tryBlocks
 *
 * Args:    lines: a value or a formula for each line; one not made yet under an id below 0, with the
 *          page (`home`) it is typed on and the block (`brick`), whose arrows may bring values
 * Returns: what they would give (POST /v1/variables/trial), nothing written
 */
export async function tryBlocks(lines: readonly TrialLine[]): Promise<Tried> {
  const answer = await post('/v1/variables/trial', {
    lines: lines.map((line) => ({ ...line, input: withPoints(line.input), block: true })),
  });
  const results = new Map<number, LineResult>();

  if (isRecord(answer['results'])) {
    for (const [id, value] of Object.entries(answer['results'])) {
      const result = parseResult(value);

      if (result) {
        results.set(Number(id), result);
      }
    }
  }

  return {
    results,
    blocks: facesOf(answer['blocks']),
    labels: labelsOf(answer['arrows']),
  };
}

/**
 * writeNumbers
 *
 * Args:    comma: whether the numbers of the blocks and of the arrows take one
 * Returns: once the server wrote them so (POST /v1/numbers)
 */
export async function writeNumbers(comma: boolean): Promise<void> {
  await post('/v1/numbers', { comma });
}
