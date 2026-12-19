// The blocks that calculate as the API gives and takes them (docs/specs/formulas.md, step 3): blocks made
// from a formula, changed, or taken back to a state the server answered, and the trial that says what
// they would show, nothing written.
import {
  parseArrowLines,
  parseCases,
  parseResult,
  parseSections,
  type ArrowLine,
  type LineResult,
  type PageCase,
  type VariableSection,
} from './lines.js';
import { KEEPALIVE_MAX, withPoints } from './typed-numbers.js';
import { parseVariables, type Variable } from './variables.js';

/** The parts a block shows, added: its name, its formula, its result. */
export const SHOWN_NAME = 1;
export const SHOWN_FORMULA = 2;
export const SHOWN_RESULT = 4;

/**
 * BlockState
 *
 * Usage:  a block, or an arrow, as the server keeps it for an undo: sent back as it was answered, never
 * read here.
 */
export interface BlockState {
  brick?: number;
  arrow?: number;
  state: unknown;
}

/**
 * BlockChange
 *
 * Usage:  a change of a block: its value or formula as typed, its line's name, the unit its result is
 * shown in, the parts shown, a line that lives elsewhere shown, the test that watches the object (null
 * for none), or a block no more (`off`, its text then `text`). `was` is the text an undo gives back.
 * A copy of a calculation is placed by its section (`calculation`), and has inputs of its own, by the
 * ids of its lines. Of an arrow: the formula its label shows (`input`), a label written by hand (`text`,
 * "" to show its value again), and the inputs it has for itself, by the calculation's lines, null for the
 * block's.
 */
export interface BlockChange {
  brick?: number;
  arrow?: number;
  calculation?: number;
  inputs?: Record<string, string | null>;
  input?: string;
  /** Its title, "" for none. */
  name?: string;
  unit?: string | null;
  /** Calculated without its units (docs/specs/formulas-for-people.md, item 28). */
  loose?: boolean;
  /** A box whose text is a number, pressed or pointed at: a formula may read it, and nothing of it
   * changes (item 13). */
  read?: true;
  shown?: number;
  show?: number;
  /** Its line put on a variables page, the box going on showing it (item 51). */
  constant?: number;
  /** A line of a variables page made this box's own, on its whiteboard (item 51). */
  take?: number;
  watch?: number | null;
  off?: boolean;
  text?: string;
  was?: { text: string; rich: boolean };
}

/**
 * BlockFace
 *
 * Usage:  what a block shows: its text, rich, and what else its line changed of it.
 */
export interface BlockFace {
  brick: number;
  text: string;
  rich?: boolean;
  fill?: number;
  align?: number;
  width?: number;
  height?: number;
}

/**
 * ArrowFace
 *
 * Usage:  the label an arrow shows.
 */
export interface ArrowFace {
  arrow: number;
  text: string;
}

/**
 * SavedBlocks
 *
 * Usage:  what a change of blocks answers: every variable and section, the blocks' states before and
 * after, the lines made, the bricks written and the last change logged.
 */
export interface SavedBlocks {
  variables: Variable[];
  sections: VariableSection[];
  arrows: ArrowLine[];
  cases: PageCase[];
  before: BlockState[];
  after: BlockState[];
  changed: BlockFace[];
  labels: ArrowFace[];
  seq: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown): value is number => Number.isInteger(value);

// A change's numbers as the server reads them; a state it answered goes back as it is
function asSent(block: BlockChange | BlockState): BlockChange | BlockState {
  if ('state' in block) {
    return block;
  }

  const { input, inputs } = block;

  return {
    ...block,
    ...(input === undefined ? {} : { input: withPoints(input) }),
    ...(inputs === undefined
      ? {}
      : {
          inputs: Object.fromEntries(
            Object.entries(inputs).map(([id, own]) => [id, own === null ? null : withPoints(own)]),
          ),
        }),
  };
}

// A request answered with JSON, its refusal's message thrown; keeps: whether it outlives the page
async function post(url: string, body: unknown, keeps = false): Promise<Record<string, unknown>> {
  const text = JSON.stringify(body);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: text,
    // What is typed as the page goes is kept too
    keepalive: keeps && text.length < KEEPALIVE_MAX,
  });
  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok || !isRecord(answer)) {
    const message =
      isRecord(answer) && typeof answer['message'] === 'string' ? answer['message'] : '';
    throw new Error(message || `POST ${url} answered ${String(response.status)}.`);
  }

  return answer;
}

// The faces of an answer, those it can read
function facesOf(value: unknown): BlockFace[] {
  return Array.isArray(value)
    ? value.flatMap((entry): BlockFace[] => {
        if (!isRecord(entry) || !isInteger(entry['brick']) || typeof entry['text'] !== 'string') {
          return [];
        }

        const face: BlockFace = { brick: entry['brick'], text: entry['text'] };

        if (typeof entry['rich'] === 'boolean') {
          face.rich = entry['rich'];
        }

        for (const key of ['fill', 'align', 'width', 'height'] as const) {
          const given = entry[key];

          if (typeof given === 'number') {
            face[key] = given;
          }
        }

        return [face];
      })
    : [];
}

const statesOf = (value: unknown): BlockState[] =>
  Array.isArray(value)
    ? value.flatMap((entry): BlockState[] =>
        !isRecord(entry)
          ? []
          : isInteger(entry['brick'])
            ? [{ brick: entry['brick'], state: entry['state'] }]
            : isInteger(entry['arrow'])
              ? [{ arrow: entry['arrow'], state: entry['state'] }]
              : [],
      )
    : [];

const labelsOf = (value: unknown): ArrowFace[] =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) && isInteger(entry['arrow']) && typeof entry['text'] === 'string'
          ? [{ arrow: entry['arrow'], text: entry['text'] }]
          : [],
      )
    : [];

/**
 * saveBlocks
 *
 * Args:    blocks: changes, or states answered before
 * Returns: what the server did (POST /v1/blocks); throws its refusal's message
 */
export async function saveBlocks(
  blocks: readonly (BlockChange | BlockState)[],
): Promise<SavedBlocks> {
  const answer = await post('/v1/blocks', { blocks: blocks.map(asSent) }, true);

  return {
    variables: parseVariables(answer['variables']) ?? [],
    sections: parseSections(answer['sections']),
    arrows: parseArrowLines(answer['arrows']),
    cases: parseCases(answer['cases']),
    before: statesOf(answer['before']),
    after: statesOf(answer['after']),
    changed: facesOf(answer['changed']),
    labels: labelsOf(answer['changedArrows']),
    seq: isInteger(answer['seq']) ? answer['seq'] : 0,
  };
}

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
 * Usage:  a line tried: see tryBlocks; `unit` and `loose` as a change of it would set them.
 */
export interface TrialLine {
  id: number;
  input: string;
  home?: number;
  brick?: number;
  unit?: string | null;
  loose?: boolean;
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
