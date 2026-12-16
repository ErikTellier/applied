// The order the texts' faces load in (docs/specs/typography.md, As built): the first text waits for its own
// face alone, the faces asked for in view come before the others, and widths are saved only once
// every face is there.
import { FaceLoads } from '../../src/board/face-loads.js';
import { DRAWN_FACES, FACE_ITALIC } from '../../src/board/text-faces.js';

// Source Serif 4 in 400, and in 600
const SERIF = 1;
const SERIF_SEMIBOLD = 1 | (2 << 2);
// Caveat, which draws its italic too
const HAND = 3;

// The faces started, in order, each loaded or failed by hand
function made() {
  const started: number[] = [];
  const ends = new Map<number, { done: () => void; fail: () => void }>();
  const faces = new FaceLoads((face) => {
    started.push(face);

    return new Promise<void>((resolve, reject) => {
      ends.set(face, {
        done: resolve,
        fail: () => {
          reject(new Error(`No face ${String(face)}`));
        },
      });
    });
  });
  const settle = async (face: number, how: 'done' | 'fail' = 'done'): Promise<void> => {
    ends.get(face)?.[how]();
    // What waits for it runs: a turn of the event loop
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  return { faces, started, settle };
}

describe('FaceLoads', () => {
  it('has a face once it is loaded, each started once', async () => {
    const { faces, started, settle } = made();
    let loads = 0;
    faces.onLoaded = () => {
      loads += 1;
    };

    void faces.ask(0);
    expect(started).toEqual([0]);
    expect(faces.has(0)).toBe(false);
    await settle(0);

    expect(faces.has(0)).toBe(true);
    expect(faces.loaded).toBe(1);
    expect(loads).toBe(1);
    expect(started).toEqual([0]);
  });

  it('notes the faces a text misses, as the faces that draw them, and asks for them', async () => {
    const { faces, started, settle } = made();
    void faces.ask(0);
    await settle(0);

    expect(faces.has(0)).toBe(true);
    expect(faces.missing).toBe(0);
    expect(faces.has(HAND | FACE_ITALIC)).toBe(false);
    expect(faces.has(SERIF)).toBe(false);
    expect(faces.missing).toBe((1 << HAND) | (1 << SERIF));
    expect(started).toEqual([0, HAND, SERIF]);

    // Loaded in the mask a waiting text compares its own with
    await settle(SERIF);
    expect(faces.loaded & (1 << SERIF)).not.toBe(0);
    expect(faces.loaded & (1 << HAND)).toBe(0);
  });

  it('loads the others after those asked for, and is complete only with them all', async () => {
    const { faces, started, settle } = made();
    void faces.ask(0);
    await settle(0);
    faces.has(SERIF_SEMIBOLD);
    const all = faces.askAll();
    await settle(-1);
    expect(started).toEqual([0, SERIF_SEMIBOLD]);

    await settle(SERIF_SEMIBOLD);
    expect([...started].sort((a, b) => a - b)).toEqual([...DRAWN_FACES]);

    for (const face of DRAWN_FACES) {
      expect(faces.complete).toBe(false);
      await settle(face);
    }

    await all;
    expect(faces.complete).toBe(true);
  });

  it('draws the rest when a face fails, but never says it is complete', async () => {
    const { faces, settle } = made();
    void faces.ask(0);
    await settle(0);
    expect(faces.has(SERIF)).toBe(false);
    const all = expect(faces.askAll()).rejects.toThrow('No face 1');
    await settle(SERIF, 'fail');

    for (const face of DRAWN_FACES) {
      await settle(face);
    }

    await all;
    expect(faces.has(HAND)).toBe(true);
    expect(faces.has(SERIF)).toBe(false);
    expect(faces.complete).toBe(false);
  });
});
