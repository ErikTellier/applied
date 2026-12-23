// The trials of a formula typed in a block (src/board/block-trials.ts): sent once the boxes it reads are values. The
// server is faked by its requests, not by a module mocked, which an import left by another file would undo (blocks.spec.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrialLine } from '../../src/api/block-trials.js';
import { trialsOf } from '../../src/board/block-trials.js';
import type { BlockDesk } from '../../src/board/blocks.js';

const asked = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({})));

const lines: TrialLine[] = [{ id: -1, input: '= 12 * 3' }];

beforeEach(() => {
  asked.mockClear();
  vi.stubGlobal('fetch', asked);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('attempt', () => {
  it('waits for a box the same press has read, after it wrote the formula', async () => {
    const desk = { reads: Promise.resolve() } as unknown as BlockDesk;
    let read: () => void = () => undefined;

    const answered = new Promise<void>((told) => {
      trialsOf(desk).attempt(lines, false, () => {
        told();
      });
    });
    // The press goes on: the box is asked for once the formula is written
    desk.reads = new Promise<void>((done) => {
      read = done;
    });

    await new Promise((later) => setTimeout(later));
    expect(asked).not.toHaveBeenCalled();

    read();
    await answered;
    expect(asked).toHaveBeenCalledOnce();
    expect(JSON.parse(asked.mock.calls[0]?.[1]?.body as string)).toEqual({
      lines: [{ ...lines[0], block: true }],
    });
  });
});

// A surface turned by the page (docs/specs/plots-and-algebra.md, item 15c)
describe('draw', () => {
  // A board of one block just made, known by its reference and by its number
  function board() {
    const shown: Record<string, unknown>[] = [];
    const held: string[] = [];
    let text = 'at rest';
    const desk = {
      idOf: () => 7,
      host: {
        fieldsOf: () => ({ text, rich: true, fill: 0 }),
        hold: (key: string) => held.push(key),
        release: (key: string) => held.splice(held.indexOf(key), 1),
        show: (key: string, fields: { text?: string }) => {
          shown.push({ key, ...fields });
          text = fields.text ?? text;
        },
        labelOf: () => undefined,
      },
    } as unknown as BlockDesk;
    return { desk, held, shown, text: () => text };
  }

  it('given up, gives back what the block showed at first, whatever name it went by', async () => {
    asked.mockResolvedValueOnce(Response.json({ blocks: [{ brick: 7, text: 'sampled' }] }));
    const { desk, held, text } = board();
    const trials = trialsOf(desk);
    trials.draw('ref-1', 'turned');
    await new Promise<void>((told) => {
      trials.attempt(
        lines,
        true,
        () => {
          told();
        },
        (key, words) => `${key} ${words}, turned`,
      );
    });
    expect(held).toEqual(['#7']);
    expect(text()).toMatch(/turned$/u);

    // At once: one entered again in the same turn is not put back after it
    void trials.settle(false);
    expect(text()).toBe('at rest');
    expect(held).toEqual([]);
  });
});
