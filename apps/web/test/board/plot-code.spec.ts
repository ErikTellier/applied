// The plots' code (src/board/plot-code.ts): nothing of it fetched for a board without a plot, asked for once as soon as
// one is seen, and asked for again when it fails.
import type { BrickFields } from '@applied/contracts/change';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import { SURFACE_MARK } from '@applied/contracts/surface';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// How many times the code was fetched, and how many of these fail
const fetched = vi.hoisted(() => ({ times: 0, failures: 0, surfaces: 0 }));

const PLOT = `${PLOT_MARK}a plot`;
const SURFACE = `${PLOT_MARK}${SURFACE_MARK}a surface`;
const BLOCK: BrickFields = {
  locked: false,
  image: '',
  x: 10,
  y: 20,
  width: 320,
  height: 220,
  fill: 0,
  border: 1,
  dashed: false,
  text: 'A **note**',
  rich: true,
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 1,
  groups: [],
  angle: 0,
};
const chunk = (...texts: string[]) => ({
  texts: { bytes: new TextEncoder().encode(texts.join('')) },
});

// A page of its own for each test: the code is asked for once a page
async function page() {
  const code = await import('../../src/board/plot-code.js');
  const { LiveLayer } = await import('../../src/board/live-layer.js');
  const { layoutText } = await import('../../src/board/text-layout.js');
  const { PLOT_FACE } = await import('../../src/board/text-faces.js');
  return { ...code, LiveLayer, layoutText, PLOT_FACE };
}

beforeEach(() => {
  vi.resetModules();
  fetched.times = 0;
  fetched.failures = 0;
  fetched.surfaces = 0;
  vi.doMock('../../src/board/plot-drawing.js', () => {
    fetched.times += 1;

    if (fetched.times <= fetched.failures) {
      throw new Error('Offline.');
    }

    return { plotIn: () => undefined };
  });
  vi.doMock('../../src/board/surface-drawing.js', () => {
    fetched.surfaces += 1;
    return { wordsIn: () => undefined };
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../../src/board/plot-drawing.js');
  vi.doUnmock('../../src/board/surface-drawing.js');
});

describe('the code of the plots', () => {
  it('is not fetched for a board that has none', async () => {
    const { layoutText, LiveLayer, plotCode, withPlots } = await page();
    const plain = chunk('Alone', '\u{E004}1 2\u{E005}x^2', 'é');
    // Given back at once, with no promise made
    expect(withPlots(plain)).toBe(plain);
    new LiveLayer().put('note', undefined, BLOCK, 0);
    layoutText(BLOCK.text, 1, 320, 220, (part) => part.length / 2, 0, 0, true);
    await new Promise((done) => {
      setTimeout(done, 20);
    });
    expect(plotCode.now).toBeUndefined();
    expect(fetched.times).toBe(0);
  });

  it('comes with the first chunk that has one, once for all of them', async () => {
    const { plotCode, withPlots } = await page();
    const first = chunk('Alone', PLOT);
    const given = withPlots(first);
    const other = withPlots(chunk(PLOT));
    expect(plotCode.now).toBeUndefined();
    expect(await given).toBe(first);
    await other;
    expect(plotCode.now).toBeDefined();
    expect(fetched.times).toBe(1);
    // There from now on: a chunk waits no more
    expect(withPlots(first)).toBe(first);
  });

  it("is a surface's for a surface alone, and a plot's for a plot alone", async () => {
    const { codeOf, plotCode, surfaceCode, SURFACE_SIGN, withPlots } = await page();
    // Written twice, so that who meets a text does not load what reads it
    expect(SURFACE_SIGN).toBe(SURFACE_MARK);
    await withPlots(chunk('Alone', PLOT));
    expect([fetched.times, fetched.surfaces]).toEqual([1, 0]);
    await withPlots(chunk('Alone', SURFACE));
    expect([fetched.times, fetched.surfaces]).toEqual([1, 1]);
    expect(codeOf(PLOT)).toBe(plotCode);
    expect(codeOf(SURFACE)).toBe(surfaceCode);
  });

  it('comes with a block just written', async () => {
    const { LiveLayer, plotCode } = await page();
    new LiveLayer().put('made', undefined, { ...BLOCK, text: PLOT }, 0);
    await plotCode.arrived;
    expect(plotCode.now).toBeDefined();
  });

  it('leaves a plot out until it is there, waiting as for a font', async () => {
    const { layoutText, PLOT_FACE } = await page();
    const asked: (number | undefined)[] = [];
    const measure = (part: string, face?: number): number => {
      asked.push(face);
      return part.length / 2;
    };
    expect(layoutText(PLOT, 1, 320, 220, measure, 0, 0, true).lines).toEqual([]);
    expect(asked).toContain(PLOT_FACE);
  });

  it('is asked for again when it fails, the chunk given meanwhile', async () => {
    const { plotCode, withPlots } = await page();
    vi.useFakeTimers();
    fetched.failures = 2;
    const held = chunk(PLOT);
    const given = withPlots(held);
    // Its failure alone releases the chunk: no time has passed
    await vi.waitFor(() => {
      expect(fetched.times).toBe(1);
    });
    expect(await given).toBe(held);
    expect(plotCode.now).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => {
      expect(fetched.times).toBe(2);
    });
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.waitFor(() => {
      expect(plotCode.now).toBeDefined();
    });
  });
});

describe('nextPlot', () => {
  it('finds the plots among the other marks of a chunk', async () => {
    const { nextPlot } = await page();
    const { bytes } = chunk('\u{E004}x', PLOT, PLOT).texts;
    const first = nextPlot(bytes, 0);
    expect(first).toBe(4);
    expect(nextPlot(bytes, first + 1)).toBe(first + new TextEncoder().encode(PLOT).length);
    expect(nextPlot(chunk('\u{E004}x').texts.bytes, 0)).toBe(-1);
  });
});
