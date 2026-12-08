// When the changes are baked again (docs/specs/live-layer.md, API): 1 s after a batch, then at
// most every 2 s while batches keep coming, the chunks; the preview at most every 10 s. Off the
// request path: a batch's answer never waits for a bake. A batch saved while the chunks bake gets
// a bake of its own after; a bake another API process holds is tried again a second later; a
// failed one (a title saved at the same moment: docs/specs/interface-shell.md) is logged and
// tried again betweenBakes later. The preview follows every bake of the
// chunks, and the one at the start: one behind them is baked again.
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { bakeChanges, bakePreviewAgain } from './board.rebake.js';

/** The delays of the bakes, in ms: after a batch, between two chunk bakes, between two previews. */
export const BAKE_DELAYS = { afterBatch: 1_000, betweenBakes: 2_000, betweenPreviews: 10_000 };

/**
 * BoardBaker
 *
 * Usage:  `changed()` after every batch saved; it bakes on its own from then on. Started at the
 *         API's start too, for changes saved before a restart.
 */
@Injectable()
export class BoardBaker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BoardBaker.name);
  private chunkTimer: NodeJS.Timeout | undefined;
  private previewTimer: NodeJS.Timeout | undefined;
  private lastBake = -Infinity;
  private lastPreview = -Infinity;
  // Whether the chunks are baking, and the batches saved so far (one saved during a bake gets a
  // bake of its own after)
  private baking = false;
  private batches = 0;
  private stopped = false;

  constructor(private readonly dataSource: DataSource) {}

  onApplicationBootstrap(): void {
    this.changed();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    clearTimeout(this.chunkTimer);
    clearTimeout(this.previewTimer);
  }

  /** A batch was saved: the chunks are baked within BAKE_DELAYS.afterBatch, or betweenBakes. */
  changed(): void {
    this.batches += 1;

    if (!this.baking) {
      this.scheduleChunks(BAKE_DELAYS.afterBatch);
    }
  }

  private scheduleChunks(delay: number): void {
    if (this.chunkTimer || this.stopped) {
      return;
    }

    const wait = Math.max(delay, this.lastBake + BAKE_DELAYS.betweenBakes - performance.now());
    this.chunkTimer = setTimeout(() => {
      void this.bakeChunks();
    }, wait);
  }

  private async bakeChunks(): Promise<void> {
    this.baking = true;
    const batches = this.batches;

    try {
      const baked = await bakeChanges(this.dataSource);
      this.lastBake = performance.now();
      this.chunkTimer = undefined;

      if (baked === null) {
        this.scheduleChunks(BAKE_DELAYS.afterBatch);
      } else {
        // Even with no chunk baked now: a preview left behind (the API stopped before it) is
        // caught up at the start; one up to date is left as it is
        this.schedulePreview();
      }
    } catch (error) {
      this.chunkTimer = undefined;
      this.lastBake = performance.now();
      this.logger.error(`Baking the changes failed: ${String(error)}`);
      // Its changes wait in the live layer: tried again, not left until the next batch
      this.scheduleChunks(BAKE_DELAYS.afterBatch);
    } finally {
      this.baking = false;
    }

    if (this.batches !== batches) {
      this.scheduleChunks(BAKE_DELAYS.afterBatch);
    }
  }

  private schedulePreview(): void {
    if (this.previewTimer || this.stopped) {
      return;
    }

    const wait = Math.max(0, this.lastPreview + BAKE_DELAYS.betweenPreviews - performance.now());
    this.previewTimer = setTimeout(() => {
      void this.bakePreview();
    }, wait);
  }

  private async bakePreview(): Promise<void> {
    try {
      const baked = await bakePreviewAgain(this.dataSource);
      this.lastPreview = performance.now();
      this.previewTimer = undefined;

      if (baked === null) {
        this.schedulePreview();
      }
    } catch (error) {
      this.previewTimer = undefined;
      this.logger.error(`Baking the preview failed: ${String(error)}`);
    }
  }
}
