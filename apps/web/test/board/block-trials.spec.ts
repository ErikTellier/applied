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
