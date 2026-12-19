// The blocks that calculate as the API gives and takes them (docs/specs/formulas.md, step 3): blocks made
// from a formula, changed, or taken back to a state the server answered, and the trial that says what
// they would show, nothing written.
import { parseResult, parseSections, type LineResult, type VariableSection } from './lines.js';
import { parseVariables, type Variable } from './variables.js';

/** The parts a block shows, added: its name, its formula, its result. */
export const SHOWN_NAME = 1;
export const SHOWN_FORMULA = 2;
export const SHOWN_RESULT = 4;

/**
 * BlockState
 *
 * Usage:  a block as the server keeps it for an undo: sent back as it was answered, never read here.
 */
export interface BlockState {
  brick: number;
  state: unknown;
}

/**
 * BlockChange
 *
 * Usage:  a change of a block: its value or formula as typed, its line's name, the unit its result is
 * shown in, the parts shown, a line that lives elsewhere shown, the test that watches the object (null
 * for none), or a block no more (`off`, its text then `text`). `was` is the text an undo gives back.
 */
export interface BlockChange {
  brick: number;
  input?: string;
  name?: string;
  unit?: string | null;
  shown?: number;
  show?: number;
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
 * SavedBlocks
 *
 * Usage:  what a change of blocks answers: every variable and section, the blocks' states before and
 * after, the lines made, the bricks written and the last change logged.
 */
export interface SavedBlocks {
  variables: Variable[];
  sections: VariableSection[];
  before: BlockState[];
  after: BlockState[];
  changed: BlockFace[];
  seq: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown): value is number => Number.isInteger(value);

// A request answered with JSON, its refusal's message thrown
async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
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
    ? value.flatMap((entry) =>
        isRecord(entry) && isInteger(entry['brick'])
          ? [{ brick: entry['brick'], state: entry['state'] }]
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
  const answer = await post('/v1/blocks', { blocks });

  return {
    variables: parseVariables(answer['variables']) ?? [],
    sections: parseSections(answer['sections']),
    before: statesOf(answer['before']),
    after: statesOf(answer['after']),
    changed: facesOf(answer['changed']),
    seq: isInteger(answer['seq']) ? answer['seq'] : 0,
  };
}

/**
 * Tried
 *
 * Usage:  a trial's answer: the results by line, and what the blocks that show them would show.
 */
export interface Tried {
  results: Map<number, LineResult>;
  blocks: BlockFace[];
}

/**
 * tryBlocks
 *
 * Args:    lines: a value or a formula for each line; one not made yet under an id below 0, with the
 *          page (`home`) it is typed on
 * Returns: what they would give (POST /v1/variables/trial), nothing written
 */
export async function tryBlocks(
  lines: readonly { id: number; input: string; home?: number }[],
): Promise<Tried> {
  const answer = await post('/v1/variables/trial', { lines });
  const results = new Map<number, LineResult>();

  if (isRecord(answer['results'])) {
    for (const [id, value] of Object.entries(answer['results'])) {
      const result = parseResult(value);

      if (result) {
        results.set(Number(id), result);
      }
    }
  }

  return { results, blocks: facesOf(answer['blocks']) };
}
