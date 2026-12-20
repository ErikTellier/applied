// The trials of a formula typed in a block (src/board/block-trials.ts): sent once the boxes it reads are values.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tryBlocks, type TrialLine } from '../../src/api/block-trials.js';
import { trialsOf } from '../../src/board/block-trials.js';
import type { BlockDesk } from '../../src/board/blocks.js';

vi.mock('../../src/api/block-trials.js', () => ({
  tryBlocks: vi.fn(() => Promise.resolve({ results: new Map(), blocks: [], labels: [] })),
}));

const lines: TrialLine[] = [{ id: -1, input: '= 12 * 3' }];

beforeEach(() => {
  vi.mocked(tryBlocks).mockClear();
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
    expect(tryBlocks).not.toHaveBeenCalled();

    read();
    await answered;
    expect(tryBlocks).toHaveBeenCalledExactlyOnceWith(lines);
  });
});
