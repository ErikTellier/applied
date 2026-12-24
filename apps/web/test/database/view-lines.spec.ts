// @vitest-environment jsdom
// The element that holds the lines of a view, over the board (src/database/view-lines.ts): what it writes, and that
// it writes nothing at a frame where nothing moved. Where its lines go is in board-signs.spec.ts.
import { ViewLines } from '../../src/database/view-lines.js';

const box = (x: number, y: number, height: number) => ({ x, y, width: 232, height });

describe('ViewLines', () => {
  it('writes nothing while neither the blocks nor the view move', () => {
    const host = document.createElement('div');
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const lines = new ViewLines(canvas);
    const boxes = new Map([
      ['v', box(0, 400, 84)],
      ['t', box(0, 0, 188)],
    ]);
    const view = { centerX: 0, centerY: 0, scale: 1 };
    const draw = (): void => {
      lines.draw(view, { width: 800, height: 600 }, (key) => boxes.get(key));
    };
    const root = host.querySelector<SVGSVGElement>('[data-testid=view-lines]');
    draw();
    expect(root?.style.display).toBe('none');
    lines.pairs = [['v', 't']];
    draw();
    expect(root?.style.display).toBe('block');
    expect(root?.querySelectorAll('path')).toHaveLength(1);

    const written = vi.spyOn(Element.prototype, 'setAttribute');
    lines.pairs = [['v', 't']];
    draw();
    expect(written).not.toHaveBeenCalled();
    view.centerX = 10;
    draw();
    expect(written).toHaveBeenCalledTimes(1);
    boxes.set('v', box(5, 400, 84));
    draw();
    // The path, and the two places of its dot
    expect(written).toHaveBeenCalledTimes(4);
    written.mockRestore();

    lines.pairs = [];
    draw();
    expect(root?.style.display).toBe('none');
    lines.destroy();
    expect(host.children).toHaveLength(1);
  });

  it('puts the lines of two views each at its own tables', () => {
    const host = document.createElement('div');
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const lines = new ViewLines(canvas);
    // Each view under the table it reads: the line ends on the left side of that table
    const boxes = new Map([
      ['a', box(0, 400, 84)],
      ['under a', box(0, 0, 188)],
      ['b', box(900, 700, 84)],
      ['under b', box(900, 100, 188)],
    ]);
    lines.pairs = [
      ['a', 'under a'],
      ['b', 'under b'],
    ];
    const view = { centerX: 0, centerY: 0, scale: 1 };
    lines.draw(view, { width: 0, height: 0 }, (key) => boxes.get(key));
    const placed = host.querySelector('g')?.getAttribute('transform') ?? '';
    const [x = NaN] = (/-?[\d.]+/u.exec(placed) ?? []).map(Number);
    const ends = [...host.querySelectorAll('circle')].map(
      (dot) => x + Number(dot.getAttribute('cx')),
    );
    expect(ends).toEqual([0, 900]);
  });
});
