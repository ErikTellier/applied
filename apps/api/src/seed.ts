// `pnpm seed --count <n> [--seed <s>]`: replaces the board with n generated squares, the same for
// the same n and s, and bakes its chunks and preview atlas (docs/specs/engine-optimisation.md).
// Migrates the database first, so it works on a new one without starting
// the API.
import { parseArgs } from 'node:util';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { generateSquares } from './board/board.seed.js';
import { replaceSquares } from './board/board.store.js';
import { loadEnv } from './config/env.js';
import { dataSourceOptions, databaseSettings } from './database/database.config.js';
import { migrate } from './database/database.migrate.js';

// The largest board the engine is specified for
const MAX_COUNT = 1_000_000;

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
function readArguments(): { count: number; seed: number } {
  const { values } = parseArgs({
    options: {
      count: { type: 'string' },
      seed: { type: 'string', default: DEFAULT_SEED },
    },
  });
  const count = Number(values.count);
  const seed = Number(values.seed);

  if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT) {
    throw new Error(`--count must be an integer from 0 to ${String(MAX_COUNT)}`);
  }

  if (!Number.isInteger(seed)) {
    throw new Error('--seed must be an integer');
  }

  return { count, seed };
}

// A size in kilobytes, for the log
function kilobytes(bytes: number): string {
  return `${(bytes / BYTES_PER_KB).toFixed(0)} KB`;
}

loadEnv();
const { count, seed } = readArguments();
const dataSource = new DataSource(dataSourceOptions(databaseSettings()));
await dataSource.initialize();

try {
  await migrate(dataSource);
  const started = Date.now();
  const board = await replaceSquares(dataSource, generateSquares(count, seed), {
    step: (name, ms) => {
      logger.log(`${name} in ${ms.toFixed(0)} ms`);
    },
  });
  logger.log(
    board
      ? `board v${String(board.version)}: ${String(board.count)} squares (seed ${String(seed)}), ` +
          `${String(board.chunks)} chunks (${kilobytes(board.chunkBytes)}), ` +
          `a preview of ${String(board.preview.columns)} × ${String(board.preview.rows)} tiles (${kilobytes(board.previewBytes)}), ` +
          `in ${String(Date.now() - started)} ms`
      : `board emptied in ${String(Date.now() - started)} ms`,
  );
} finally {
  await dataSource.destroy();
}
