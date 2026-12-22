// @vitest-environment jsdom
// The inspector of a variables page's line (docs/specs/variables-pages.md, items 7 to 9 and 11): what
// a line depends on and what reads it, its formula's names matched to the lines they are, the range
// "Try a range" starts with and its curve scaled to its picture, the cases of a test over a range,
// what follows a value given and a test tried over a range, "Check this page", and the inspector's
// sections as a person reads them.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { Variable } from '../../src/api/variables.js';
import { pieceOf } from '../../src/board/formula-pieces.js';
import { CaseGrid } from '../../src/ui/variables-page/case-grid.js';
import {
  byId,
  checkPage,
  defaultRange,
  dependsOn,
  followersOf,
  formulaParts,
  givenBehind,
  plotCurve,
  pointAt,
  readersOf,
  sliderStep,
  triedCases,
  wholeCases,
} from '../../src/ui/variables-page/line-deps.js';
import { LineInspector } from '../../src/ui/variables-page/line-inspector.js';
import { PageCheck } from '../../src/ui/variables-page/page-check.js';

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

// What is seldom used, shown: its line "More" was left open
beforeEach(() => {
  localStorage.setItem('applied.formula-more', 'open');
});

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

describe('followersOf', () => {
  it('finds the formulas and tests a value given leads to, the nearest first', () => {
    expect(followersOf(1, LINES)).toEqual([4, 5, 7, 6]);
    expect(followersOf(3, LINES)).toEqual([5, 6]);
    expect(followersOf(6, LINES)).toEqual([]);
  });
});

describe('triedCases', () => {
  it('reads a test tried over a range: its cases, how many fail and the first that does', () => {
    const points = [
      [0, null, null],
      [1, null, null],
      [2, null, null],
      [3, null, null],
    ] as const;
    expect(triedCases(points, [true, true, false, null])).toEqual({
      cases: [
        { at: 0, holds: true },
        { at: 1, holds: true },
        { at: 2, holds: false },
        { at: 3, holds: null },
      ],
      failing: 1,
      first: 2,
      unknown: 1,
    });
    expect(triedCases(points.slice(0, 2), [true, true]).failing).toBe(0);
  });

  it('never counts a case that cannot be calculated as false', () => {
    const points = [
      [5, null, null],
      [15.1, null, null],
      [40, null, null],
    ] as const;
    expect(triedCases(points, [true, null, false])).toMatchObject({
      failing: 1,
      first: 40,
      unknown: 1,
    });
  });
});

describe('wholeCases', () => {
  it('tries a count at whole numbers alone, within the range asked', () => {
    // 5 to 500 in 50 cases: a step of 11, so 46 cases from 5 to 500
    expect(wholeCases({ from: 5, to: 500 }, 50)).toEqual({
      range: { from: 5, to: 500 },
      count: 46,
    });
    expect(wholeCases({ from: 0, to: 10 }, 50)).toEqual({ range: { from: 0, to: 10 }, count: 11 });
    expect(wholeCases({ from: 0.5, to: 7.5 }, 50)).toEqual({
      range: { from: 1, to: 7 },
      count: 7,
    });
  });
});

describe('checkPage', () => {
  it('counts the tests and lists those false or not calculated, with why', () => {
    const test = (id: number, result: Variable['result']): Variable => ({
      id,
      name: `T${String(id)}`,
      line: `T${String(id)}`,
      kind: 'test',
      ord: id,
      formula: 'x',
      ...(result ? { result } : {}),
    });
    const lines = [
      line(1),
      test(10, { text: 'True', test: true }),
      test(11, { text: 'False', test: false }),
      test(12, { error: 'gap is not here' }),
      test(13, {
        test: false,
        cases: 50,
        from: 0,
        first: 40,
        fails: [40, 41],
        letter: 'n',
      }),
      test(14, { test: false, cases: 50, from: 0, first: 40, fails: [40], letter: 'n' }),
    ];
    const check = checkPage(lines);
    expect(check.tests).toBe(5);
    expect(check.failing.map(({ line: failing, why }) => [failing.id, why])).toEqual([
      [11, 'False'],
      [12, 'gap is not here'],
      [13, '2 of 50 cases false, from n = 40'],
      [14, 'False at n = 40'],
    ]);
    // A trial being dragged stands in for its line's result
    expect(checkPage(lines, new Map([[11, { test: true }]])).failing).toHaveLength(3);
  });
});

describe('PageCheck', () => {
  it('runs every test of the page on a press and goes to a failing one', () => {
    const onGo = vi.fn();
    const failing: Variable = {
      ...line(6),
      result: { text: 'False', test: false },
    };
    render(<PageCheck lines={[line(1), line(5), failing]} onGo={onGo} />);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check this page' }));
    expect(screen.getByText('1 of 1 test fails:')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(onGo).toHaveBeenCalledWith(6);
  });

  it('says when every test holds, and when there is none', () => {
    const { rerender } = render(<PageCheck lines={[line(6)]} onGo={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check this page' }));
    expect(screen.getByText('Its test holds.')).toBeTruthy();
    rerender(<PageCheck lines={[line(1)]} onGo={vi.fn()} />);
    expect(screen.getByText('This page has no tests yet.')).toBeTruthy();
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

describe('formulaParts and primes', () => {
  const named = (typed: string): string[] =>
    formulaParts({ ...line(7), typed, reads: [] }, KNOWN)
      .filter((part) => part.name)
      .map((part) => part.text);

  it("reads a derivative's prime as a prime, a quote elsewhere as a quoted name", () => {
    expect(named("f'(x) + f'(x)")).toEqual(['f', 'x', 'f', 'x']);
    expect(named("f''(2) + x")).toEqual(['f', 'x']);
    expect(named("'gap-small' * 2")).toEqual(["'gap-small'"]);
    expect(named("f'(x) + 'gap-small'")).toEqual(['f', 'x', "'gap-small'"]);
    expect(named("'it''s' + g'(2)")).toEqual(["'it''s'", 'g']);
    // After a function that several boxes are named as, written as a piece
    expect(named(`${pieceOf('line', 1, 'f')}'(x) + g'(x)`)).toEqual(['f', 'x', 'g', 'x']);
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
                ? {
                    bricks: [9, 12],
                    pages: [
                      {
                        page: 20,
                        count: 2,
                        bricks: [9, 12],
                        box: { x: 10, y: 20, width: 300, height: 100 },
                      },
                    ],
                  }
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
    // Their page opened at their box, with them selected there
    expect(onSelectUses).toHaveBeenCalledWith({
      page: 20,
      count: 2,
      bricks: [9, 12],
      box: { x: 10, y: 20, width: 300, height: 100 },
    });
    // Try a range against Rf or C
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(await screen.findByText('Dashed: the limit')).toBeTruthy();
  });
});

describe('Shown in', () => {
  it("keeps the unit a formula's result is shown in, and gives the choice back when emptied", () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ bricks: [], pages: [] })))),
    );
    const onUnit = vi.fn();
    const moment: Variable = {
      ...line(4),
      result: { text: '6 J', number: '6', unit: 'J' },
    };
    const { rerender } = render(
      <LineInspector
        line={moment}
        lines={LINES}
        sections={[]}
        pages={[]}
        onGo={vi.fn()}
        onSet={vi.fn()}
        onUnit={onUnit}
        onSelectUses={vi.fn()}
      />,
    );
    const field = screen.getByRole('textbox', { name: 'Shown in' });
    expect(field.getAttribute('placeholder')).toBe('J');
    fireEvent.change(field, { target: { value: 'N·m' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onUnit).toHaveBeenLastCalledWith(4, 'N·m');

    rerender(
      <LineInspector
        line={{ ...moment, unit: 'N·m' }}
        lines={LINES}
        sections={[]}
        pages={[]}
        onGo={vi.fn()}
        onSet={vi.fn()}
        onUnit={onUnit}
        onSelectUses={vi.fn()}
      />,
    );
    const kept = screen.getByRole('textbox', { name: 'Shown in' });
    fireEvent.change(kept, { target: { value: '' } });
    fireEvent.blur(kept);
    expect(onUnit).toHaveBeenLastCalledWith(4, null);
  });
});

describe('Try a range on a value given and on a test', () => {
  // The curve server: a test's points are whether it holds, a number's are results
  const serve = (asked: unknown[]): void => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes('/curve')) {
          const body = JSON.parse(init?.body as string) as { line: number; count: number };
          asked.push(body);
          const test = body.line === 6;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                points: [
                  [1, test ? true : 0.9, null],
                  [10, test ? true : 0.8, null],
                  [50, test ? false : 0.5, null],
                  [100, test ? false : 0.3, null],
                ],
                unit: '',
                xUnit: 'nF',
                at: 10,
                limit: false,
              }),
            ),
          );
        }

        return Promise.resolve(new Response(JSON.stringify({ bricks: [], pages: [] })));
      }),
    );
  };
  const inspect = (id: number): void => {
    render(
      <LineInspector
        line={line(id)}
        lines={LINES}
        sections={[]}
        pages={[]}
        onGo={vi.fn()}
        onSet={vi.fn()}
        onSelectUses={vi.fn()}
      />,
    );
  };

  it('tries a value given over its range and shows what follows it, chosen in a list', async () => {
    const asked: unknown[] = [];
    serve(asked);
    inspect(2);
    expect(screen.getByRole('heading', { name: 'Try a range' })).toBeTruthy();
    // C leads to fc, gain, width and Check: fc is shown first
    const show = screen.getByRole('combobox');
    expect([...show.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
      'fc',
      'gain',
      'width',
      'Check',
    ]);
    expect(
      await screen.findByRole('img', { name: /^fc as C goes from 1 nF to 100 nF$/u }),
    ).toBeTruthy();
    expect(asked[0]).toMatchObject({ line: 4, of: 2, count: 200 });
    // The test that follows it: its cases over the range, a cross where it is false
    fireEvent.change(show, { target: { value: '6' } });
    expect(await screen.findByText('Check: 2 of 4 false, the first at C = 50 nF')).toBeTruthy();
    expect(asked[asked.length - 1]).toMatchObject({ line: 6, of: 2, count: 50 });
    const squares = screen.getAllByRole('button', { name: /^C = / });
    expect(squares).toHaveLength(4);
    expect(squares.filter((square) => square.querySelector('svg'))).toHaveLength(2);
    // The case where C stands now (10 nF) is marked
    expect(squares[1]?.getAttribute('data-current')).toBe('true');
  });

  it('tries a test over a range of one of its values, as a grid of cases', async () => {
    const asked: unknown[] = [];
    serve(asked);
    inspect(6);
    expect(await screen.findByText('Check: 2 of 4 false, the first at f = 50 Hz')).toBeTruthy();
    expect(asked[0]).toMatchObject({ line: 6, of: 3, count: 50 });
    fireEvent.click(screen.getByRole('button', { name: 'f = 50 Hz: false' }));
    expect(screen.getByRole('status').textContent).toBe('f = 50 Hz: false');
  });

  it('keeps the slider for a value nothing follows', () => {
    serve([]);
    render(
      <LineInspector
        line={given(30, 'alone', 5, 'mm')}
        lines={[...LINES, given(30, 'alone', 5, 'mm')]}
        sections={[]}
        pages={[]}
        onGo={vi.fn()}
        onSet={vi.fn()}
        onSelectUses={vi.fn()}
      />,
    );
    expect(screen.getByText('Nothing follows it yet: the slider changes it.')).toBeTruthy();
    expect(screen.getByRole('slider')).toBeTruthy();
  });
});
