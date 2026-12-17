// @vitest-environment jsdom
// The inspector of a variables page's line (docs/specs/variables-pages.md, items 7 to 9 and 11): what
// a line depends on and what reads it, its formula's names matched to the lines they are, the range
// "Try a range" starts with and its curve scaled to its picture, the cases of a test over a range,
// and the inspector's sections as a person reads them.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { Variable } from '../../src/api/variables.js';
import { CaseGrid } from '../../src/ui/variables-page/case-grid.js';
import {
  byId,
  defaultRange,
  dependsOn,
  formulaParts,
  givenBehind,
  plotCurve,
  pointAt,
  readersOf,
  sliderStep,
} from '../../src/ui/variables-page/line-deps.js';
import { LineInspector } from '../../src/ui/variables-page/line-inspector.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The low-pass filter of "LED and filter": f and Rf, C given; fc and gain calculated
const given = (id: number, name: string, number: number, unit?: string): Variable => ({
  id,
  name: `Filter/${name}`,
  line: name,
  kind: 'number',
  ord: id,
  number,
  home: 10,
  section: 1,
  ...(unit ? { unit } : {}),
});
const LINES: Variable[] = [
  given(1, 'Rf', 10, 'kΩ'),
  given(2, 'C', 10, 'nF'),
  given(3, 'f', 1000, 'Hz'),
  {
    id: 4,
    name: 'Filter/fc',
    line: 'fc',
    kind: 'number',
    ord: 4,
    number: 1591.5,
    home: 10,
    section: 1,
    formula: '1 / (2 * pi * Rf * C)',
    reads: [1, 2],
    result: { text: '1.592 kHz' },
  },
  {
    id: 5,
    name: 'Filter/gain',
    line: 'gain',
    kind: 'number',
    ord: 5,
    number: 0.85,
    home: 10,
    section: 1,
    formula: '1 / sqrt(1 + (f / fc)^2)',
    reads: [3, 4],
    result: { text: '0.847' },
  },
  {
    id: 6,
    name: 'Filter/Check',
    line: 'Check',
    kind: 'test',
    ord: 6,
    home: 10,
    section: 1,
    formula: 'gain > 0.7',
    reads: [5],
    result: { text: 'True', test: true },
  },
  {
    id: 7,
    name: 'Board/width',
    line: 'width',
    kind: 'number',
    ord: 7,
    number: 2,
    home: 20,
    section: 2,
    formula: 'Filter.fc / 1000',
    reads: [4],
    result: { text: '1.592' },
  },
];
const KNOWN = byId(LINES);
const line = (id: number): Variable => {
  const found = KNOWN.get(id);

  if (!found) {
    throw new Error(`no line ${String(id)}`);
  }

  return found;
};

describe('dependsOn', () => {
  it('names each line read, given or a formula, and the values given through each formula', () => {
    expect(dependsOn(line(5), KNOWN)).toEqual({
      direct: [
        { id: 3, given: true },
        { id: 4, given: false },
      ],
      through: [{ via: 4, given: [1, 2] }],
    });
  });

  it('reaches the values given far behind, each once, in the order met', () => {
    expect(givenBehind(line(6), KNOWN)).toEqual([3, 1, 2]);
    expect(givenBehind(line(1), KNOWN)).toEqual([]);
  });

  it('lists the formulas that read a line by the page they are on', () => {
    expect(readersOf(4, LINES)).toEqual([
      { home: 10, lines: [line(5)] },
      { home: 20, lines: [line(7)] },
    ]);
  });
});

describe('formulaParts', () => {
  it('cuts a formula into its text and its names, each the line it is', () => {
    expect(formulaParts(line(5), KNOWN)).toEqual([
      { text: '1 / ', name: false },
      { text: 'sqrt', name: true },
      { text: '(1 + (', name: false },
      { text: 'f', name: true, id: 3 },
      { text: ' / ', name: false },
      { text: 'fc', name: true, id: 4 },
      { text: ')^2)', name: false },
    ]);
  });

  it('reads a name of another page by its last part, and keeps a number and its unit together', () => {
    expect(formulaParts(line(7), KNOWN)).toEqual([
      { text: 'Filter.fc', name: true, id: 4 },
      { text: ' / 1000', name: false },
    ]);
    const units = { ...line(7), formula: '2e3 * fc + 10 nF', reads: [4] };
    expect(formulaParts(units, KNOWN).filter((part) => part.name)).toEqual([
      { text: 'fc', name: true, id: 4 },
    ]);
  });
});

describe('the range and the curve', () => {
  it('starts from a tenth to ten times the value, and around zero for zero', () => {
    expect(defaultRange(10)).toEqual({ from: 1, to: 100 });
    expect(defaultRange(-4)).toEqual({ from: -40, to: -0.4 });
    expect(defaultRange(0)).toEqual({ from: -1, to: 1 });
  });

  it('steps the slider about 200 times', () => {
    expect(sliderStep({ from: 1, to: 100 })).toBe(0.5);
    expect(sliderStep({ from: 0, to: 2 })).toBe(0.01);
  });

  it('scales the curve and its limit together into the picture', () => {
    const points = [
      [0, 0, 5],
      [5, 5, 5],
      [10, 10, 5],
    ] as const;
    const plot = plotCurve(points, 100, 50, 5);
    expect(plot.low).toBe(0);
    expect(plot.high).toBe(10);
    expect(plot.line).toBe('0.0,45.0 50.0,25.0 100.0,5.0');
    expect(plot.limit).toBe('0.0,25.0 50.0,25.0 100.0,25.0');
    expect(pointAt(plot, points, 10)).toEqual({ x: 100, y: 5 });
    expect(pointAt(plot, points, 12)).toBeUndefined();
  });

  it('draws nothing where there is no result', () => {
    const plot = plotCurve([[0, null, null]], 100, 50);
    expect(plot.line).toBe('');
    expect(pointAt(plot, [[0, null, null]], 0)).toBeUndefined();
  });
});

describe('CaseGrid', () => {
  it('marks the false cases by a cross as well as their colour, and says a case pressed', () => {
    render(
      <CaseGrid
        result={{ test: false, cases: 46, from: 0, first: 40, fails: [40, 41, 44], letter: 'n' }}
      />,
    );
    expect(screen.getByText('3 of 46 false, the first at n = 40')).toBeTruthy();
    const squares = screen.getAllByRole('button');
    expect(squares).toHaveLength(46);
    expect(squares.filter((square) => square.querySelector('svg'))).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'n = 41: false' }));
    expect(screen.getByRole('status').textContent).toBe('n = 41: false');
  });
});

describe('LineInspector', () => {
  it('shows the formula with its names to go to, the result, what it depends on and what reads it', async () => {
    // The objects that follow it, and the curve, as the server answers them
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              url.includes('/bricks')
                ? { bricks: [9, 12], pages: [{ page: 20, count: 2 }] }
                : {
                    points: [
                      [1, 0.2, 0.7],
                      [100, 0.99, 0.7],
                    ],
                    unit: '',
                    xUnit: 'nF',
                    at: 10,
                    limit: true,
                  },
            ),
          ),
        ),
      ),
    );
    const onGo = vi.fn();
    const onSelectUses = vi.fn();
    render(
      <LineInspector
        line={line(4)}
        lines={LINES}
        sections={[
          { id: 1, page: 10, title: 'Filter', ord: 0, calculation: false, prefabs: false },
        ]}
        pages={[
          { id: 10, title: 'LED and filter', kind: 'variables' } as never,
          { id: 20, title: 'Board', kind: 'variables' } as never,
        ]}
        onGo={onGo}
        onSet={vi.fn()}
        onSelectUses={onSelectUses}
      />,
    );

    expect(screen.getByText('1.592 kHz')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Rf' })[0] ?? document.body);
    expect(onGo).toHaveBeenCalledWith(1);
    // Read by gain on this page and width on Board
    expect(screen.getByRole('button', { name: 'gain' })).toBeTruthy();
    expect(screen.getByText('this page')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'width' })).toBeTruthy();
    // Followed by two objects of Board
    fireEvent.click(await screen.findByRole('button', { name: '2 objects' }));
    expect(onSelectUses).toHaveBeenCalledWith(4);
    // Try a range against Rf or C
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(await screen.findByText('Dashed: the limit')).toBeTruthy();
  });
});
