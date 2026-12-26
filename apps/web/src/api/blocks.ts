// The blocks that calculate as the API gives and takes them (docs/specs/formulas.md, step 3): blocks made
// from a formula, changed, or taken back to a state the server answered. What they would show, nothing
// written, is asked by block-trials.ts.
import {
  parseArrowLines,
  parseCases,
  parseSections,
  type ArrowLine,
  type PageCase,
  type VariableSection,
  type PlotSight,
} from './lines.js';
import { KEEPALIVE_MAX, withPoints } from './typed-numbers.js';
import { listedVariables, readVariables, type Variable } from './variables.js';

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
  /** How its result is shown when it is known exactly (docs/specs/plots-and-algebra.md, item 26). */
  form?: 'exact' | 'decimal' | 'both';
  /** What its plot shows, null for its formula's own range (docs/specs/plots-and-algebra.md, item 14). */
  view?: PlotSight | null;
  /** Only written, or calculated; a value to fill, with its `name` (items 16 and 31). */
  written?: boolean;
  empty?: true;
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
  /** The letters nobody has made that a formula just set reads, by its brick, and the value they start with, for a
   * plot, whose curve is then seen at once. */
  missing: { brick: number; letters: string[]; start?: string }[];
  seq: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown): value is number => Number.isInteger(value);

/**
 * asSent
 *
 * Args:    block: a change, its numbers as typed
 * Returns: it with its numbers as the server reads them
 */
export function asSent(block: BlockChange): BlockChange {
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
export async function post(
  url: string,
  body: unknown,
  keeps = false,
): Promise<Record<string, unknown>> {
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
export function facesOf(value: unknown): BlockFace[] {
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

export const labelsOf = (value: unknown): ArrowFace[] =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) && isInteger(entry['arrow']) && typeof entry['text'] === 'string'
          ? [{ arrow: entry['arrow'], text: entry['text'] }]
          : [],
      )
    : [];

const missingOf = (value: unknown): SavedBlocks['missing'] =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) && isInteger(entry['brick']) && Array.isArray(entry['letters'])
          ? [
              {
                brick: entry['brick'],
                letters: entry['letters'].filter((name) => typeof name === 'string'),
                ...(typeof entry['start'] === 'string' ? { start: entry['start'] } : {}),
              },
            ]
          : [],
      )
    : [];

/**
 * saveBlocks
 *
 * Args:    blocks: changes, or states answered before; fill: whether the letters nobody has made are told
 * Returns: what the server did (POST /v1/blocks); throws its refusal's message
 */
export async function saveBlocks(
  blocks: readonly (BlockChange | BlockState)[],
  fill = false,
): Promise<SavedBlocks> {
  const known = listedVariables();
  const answer = await post(
    '/v1/blocks',
    {
      blocks: blocks.map((block) => ('state' in block ? block : asSent(block))),
      ...(fill ? { fill } : {}),
      ...(known ? { known: known.stamp } : {}),
    },
    true,
  );

  return {
    variables: readVariables(answer, known) ?? [],
    sections: parseSections(answer['sections']),
    arrows: parseArrowLines(answer['arrows']),
    cases: parseCases(answer['cases']),
    before: statesOf(answer['before']),
    after: statesOf(answer['after']),
    changed: facesOf(answer['changed']),
    labels: labelsOf(answer['changedArrows']),
    missing: missingOf(answer['missing']),
    seq: isInteger(answer['seq']) ? answer['seq'] : 0,
  };
}
