// When the changes are baked again (docs/specs/live-layer.md, API): 1 s after a batch, the preview
// after them (at the start too, for one left behind), and a batch saved while the chunks bake
// gets a bake of its own after, not left until the next batch; a bake that failed is tried
// again, without waiting for a batch.
import { DataSource } from 'typeorm';
import { BAKE_DELAYS, BoardBaker } from '../../src/board/board.baker.js';
import { bakeChanges, bakePreviewAgain } from '../../src/board/board.rebake.js';

vi.mock('../../src/board/board.rebake.js', () => ({
  bakeChanges: vi.fn(),
  bakePreviewAgain: vi.fn(),
}));

const bakeChunks = vi.mocked(bakeChanges);
const bakePreview = vi.mocked(bakePreviewAgain);

// The baker never reaches the database itself: the bakes are mocked
const noDatabase = (): DataSource => Object.create(DataSource.prototype) as DataSource;

describe('BoardBaker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    bakeChunks.mockReset();
    bakePreview.mockReset().mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('bakes the chunks 1 s after a batch', async () => {
    bakeChunks.mockResolvedValue({ baked: 1, chunks: 1 });
    const baker = new BoardBaker(noDatabase());

    baker.changed();
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.afterBatch - 1);
    expect(bakeChunks).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(bakeChunks).toHaveBeenCalledTimes(1);
    baker.onModuleDestroy();
  });

  it('catches the preview up at the start, no chunk to bake', async () => {
    bakeChunks.mockResolvedValue({ baked: 7, chunks: 0 });
    const baker = new BoardBaker(noDatabase());

    baker.onApplicationBootstrap();
    // The bake, then the preview at once after it
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.afterBatch);
    await vi.advanceTimersByTimeAsync(1);

    expect(bakePreview).toHaveBeenCalledTimes(1);
    baker.onModuleDestroy();
  });

  it('bakes again for a batch saved while the chunks bake', async () => {
    let finish: (value: { baked: number; chunks: number }) => void = () => undefined;
    bakeChunks.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    bakeChunks.mockResolvedValue({ baked: 2, chunks: 1 });
    const baker = new BoardBaker(noDatabase());

    baker.changed();
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.afterBatch);
    expect(bakeChunks).toHaveBeenCalledTimes(1);

    // A batch while the first bake runs, then that bake ends
    baker.changed();
    finish({ baked: 1, chunks: 1 });
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.betweenBakes);

    expect(bakeChunks).toHaveBeenCalledTimes(2);
    baker.onModuleDestroy();
  });

  it('tries a failed bake again, without waiting for a batch', async () => {
    bakeChunks
      .mockRejectedValueOnce(new Error('could not serialize access due to concurrent update'))
      .mockResolvedValue({ baked: 1, chunks: 1 });
    const baker = new BoardBaker(noDatabase());

    baker.changed();
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.afterBatch);
    expect(bakeChunks).toHaveBeenCalledTimes(1);

    // Again, at most every betweenBakes
    await vi.advanceTimersByTimeAsync(BAKE_DELAYS.betweenBakes - 1);
    expect(bakeChunks).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(bakeChunks).toHaveBeenCalledTimes(2);
    baker.onModuleDestroy();
  });
});
