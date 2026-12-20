// The types of chunk-arbitrary.mjs for the property tests (test/properties.spec.ts).
import type { Arbitrary } from 'fast-check';

/** A brick's row as the fixtures hold it, with its id. */
export type ChunkRow = Record<string, number | string | number[]> & { id: number };

/** A chunk's place and its bricks' rows. */
export interface GeneratedChunk {
  cx: number;
  cy: number;
  rows: ChunkRow[];
}

/** A fast-check arbitrary of chunks. */
export declare function chunkArbitrary(): Arbitrary<GeneratedChunk>;
