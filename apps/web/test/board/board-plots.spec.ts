// The blocks' plots drawn (src/board/board-plots.ts): one just written is drawn at once with its block, whether or not a
// chunk of its place has reached the page.
import { readFileSync } from 'node:fs';
import type { BrickFields } from '@applied/contracts/change';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import { BoardPlots } from '../../src/board/board-plots.js';
import { LiveLayer } from '../../src/board/live-layer.js';

// The programs are read by the GPU alone
vi.mock('pixi.js', async (original) => {
  const pixi = await original<typeof import('pixi.js')>();
  return { ...pixi, GlProgram: { from: () => ({}) }, Shader: vi.fn() };
});

const [{ text }] = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/plots.json', import.meta.url),
    'utf8',
  ),
) as [{ text: string }];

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
  text: PLOT_MARK + text,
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
const VIEW = { minX: 0, minY: 0, maxX: 800, maxY: 600 };

describe('BoardPlots', () => {
  it('draws the plot of a block just written on a page with no chunk yet', () => {
    const live = new LiveLayer();
    live.put('made', undefined, BLOCK, 0);
    const plots = new BoardPlots();
    expect(plots.update([], live, VIEW)).toBe(1);
    expect(plots.layer.children.map(({ renderable }) => renderable)).toEqual([true]);
    // Far out, where no brick is drawn as a square
    expect(plots.update(undefined, live, VIEW)).toBe(0);
    expect(plots.layer.children.map(({ renderable }) => renderable)).toEqual([false]);
  });
});
