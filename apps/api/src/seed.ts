// `pnpm seed --count <n> [--arrows <m>] [--seed <s>]`: replaces the board with n generated bricks
// and m arrows between neighbours, the same for the same n, m and s, and bakes its chunks, preview
// atlas and arrows' snapshot (docs/specs/brick.md, docs/specs/arrows.md).
// Migrates the database first, so it works on a new one without starting
// the API.
import { parseArgs } from 'node:util';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { generateArrows, generateBricks } from './board/board.seed.js';
import { replaceBricks } from './board/board.store.js';
import { loadEnv } from './config/env.js';
import { dataSourceOptions, databaseSettings } from './database/database.config.js';
import { migrate } from './database/database.migrate.js';

// The largest board the engine is specified for
const MAX_COUNT = 1_000_000;

// The most arrows the engine is specified for (docs/specs/arrows.md)
const MAX_ARROWS = 100_000;

const BYTES_PER_KB = 1024;

const DEFAULT_SEED = '1';

const logger = new Logger('Seed');

/**
 * readArguments
 *
 * Args:    none
 * Returns: the count and the seed of the command line; throws when one is not an integer or
 * the count is out of 0..MAX_COUNT
 */
function readArguments(): { count: number; arrows: number; seed: number } {
  const { values } = parseArgs({
    options: {
      count: { type: 'string' },
      arrows: { type: 'string', default: '0' },
      seed: { type: 'string', default: DEFAULT_SEED },
    },
  });
  const count = Number(values.count);
  const seed = Number(values.seed);
  const arrows = Number(values.arrows);

  if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT) {
    throw new Error(`--count must be an integer from 0 to ${String(MAX_COUNT)}`);
  }

  if (!Number.isInteger(arrows) || arrows < 0 || arrows > MAX_ARROWS) {
    throw new Error(`--arrows must be an integer from 0 to ${String(MAX_ARROWS)}`);
  }

  if (!Number.isInteger(seed)) {
    throw new Error('--seed must be an integer');
  }

  return { count, arrows, seed };
}

// A size in kilobytes, for the log
function kilobytes(bytes: number): string {
  return `${(bytes / BYTES_PER_KB).toFixed(0)} KB`;
}

loadEnv();
const { count, arrows, seed } = readArguments();
const dataSource = new DataSource(dataSourceOptions(databaseSettings()));
await dataSource.initialize();

try {
  await migrate(dataSource);
  const started = Date.now();
  const bricks = generateBricks(count, seed);
  const board = await replaceBricks(dataSource, bricks, {
    arrows: generateArrows(bricks, arrows, seed),
    step: (name, ms) => {
      logger.log(`${name} in ${ms.toFixed(0)} ms`);
    },
  });
  logger.log(
    `board v${String(board.version)}: ${String(board.count)} bricks and ${String(arrows)} arrows (seed ${String(seed)}), ` +
      `${String(board.chunks)} chunks (${kilobytes(board.chunkBytes)}), ` +
      `a preview of ${String(board.preview.columns)} × ${String(board.preview.rows)} tiles (${kilobytes(board.previewBytes)}), ` +
      `in ${String(Date.now() - started)} ms`,
  );
} finally {
  await dataSource.destroy();
}
