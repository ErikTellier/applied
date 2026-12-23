// The surfaces of the pages not shown yet, their triangles made ahead (docs/specs/session-recorder.md, "As built: the loop's
// sixth lap"): one at a time, each once, and no more than are allowed.
import { readFileSync } from 'node:fs';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import { GlProgram, type WebGLRenderer } from 'pixi.js';
import { BoardSurfaces } from '../../src/board/board-surfaces.js';
import type { BakedChunk } from '../../src/board/live-layer.js';

// No GPU here: what it draws with is not asked for
vi.spyOn(GlProgram, 'from').mockReturnValue(Object.create(GlProgram.prototype) as GlProgram);

const { text: FIXTURE } = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/surfaces.json', import.meta.url),
    'utf8',
  ),
) as { text: string };

const SURFACE = `${PLOT_MARK}${FIXTURE}`;

// A chunk as `prepare` reads it: its texts alone
function chunkOf(texts: string[]): BakedChunk {
  const written = texts.map((text) => new TextEncoder().encode(text));
  const offsets = [0];
  written.forEach(({ length }, i) => offsets.push(Number(offsets[i]) + length));
  const bytes = new Uint8Array(Number(offsets.at(-1)));
  written.forEach((one, i) => {
    bytes.set(one, offsets[i]);
  });
  return { texts: { bytes, offsets: Uint32Array.from(offsets) } } as unknown as BakedChunk;
}

const surfaces = (): BoardSurfaces =>
  new BoardSurfaces(
    { runners: { contextChange: { add: vi.fn() } } } as unknown as WebGLRenderer,
    vi.fn(),
  );

describe('prepare', () => {
  it('makes one surface a call, the same one once, and says when none is left', () => {
    const layer = surfaces();
    const chunks = [chunkOf(['no plot', SURFACE]), chunkOf([SURFACE])];
    expect(layer.prepare(chunks)).toBe(true);
    expect(layer.prepare(chunks)).toBe(false);
    expect(surfaces().prepare([chunkOf(['no plot'])])).toBe(false);
  });

  it('stops at what the memory is meant for', () => {
    const layer = surfaces();
    // A name that differs makes them different, and no other part of them
    const chunks = [chunkOf(Array.from({ length: 20 }, (_, i) => `${SURFACE}${String(i)}`))];
    let made = 0;

    while (made < 20 && layer.prepare(chunks)) {
      made += 1;
    }

    expect(made).toBe(12);
  });
});
