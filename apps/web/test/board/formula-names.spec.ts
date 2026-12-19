// The names a formula typed on a whiteboard may read (docs/specs/formulas.md, items 3, 4 and 20).
import { describe, expect, it } from 'vitest';
import type { Variable } from '../../src/api/variables.js';
import { inked, namesOn, writtenName } from '../../src/board/formula-names.js';

const line = (id: number, name: string, home: number, more: Partial<Variable> = {}): Variable => ({
  id,
  name,
  kind: 'number',
  ord: id,
  home,
  ...more,
});

describe('writtenName', () => {
  it('leaves a name of words bare, and quotes one that would not read back', () => {
    expect(writtenName('Copper plates')).toBe('Copper plates');
    expect(writtenName('Cables 2')).toBe('Cables 2');
    expect(writtenName('gap-small')).toBe("'gap-small'");
    expect(writtenName("it's")).toBe("'it''s'");
    expect(writtenName('per')).toBe("'per'");
  });
});

describe('namesOn', () => {
  it("gives the page's own names bare, and the other pages' after their page", () => {
    const lines = [line(1, 'L', 2), line(2, 'Cables', 1), line(3, 'Blue', 1, { kind: 'colour' })];
    const names = namesOn(1, lines, [
      { id: 1, title: 'Factory' },
      { id: 2, title: 'Arm' },
    ]);

    expect([...names].map(([name, { id }]) => [name, id])).toEqual([
      ['Cables', 2],
      ['Arm.L', 1],
    ]);
  });

  it("gives a copy's inputs and results by its name, and not its steps", () => {
    const lines = [
      line(1, 'Cables/out', 1, { line: 'out', section: 4, part: 'input' }),
      line(2, 'Cables/rate', 1, { line: 'rate', section: 4, part: 'step' }),
      line(3, 'Cables/machines', 1, { line: 'machines', section: 4, part: 'result' }),
    ];
    const copy = {
      id: 4,
      page: 1,
      title: 'Cables',
      ord: 0,
      calculation: false,
      prefabs: false,
      copyOf: 2,
    };

    expect([...namesOn(1, lines, [{ id: 1, title: 'Factory' }], [copy]).keys()]).toEqual([
      'Cables.out',
      'Cables.machines',
    ]);
  });
});

describe('inked', () => {
  const names = new Map([
    ['Copper', line(1, 'Copper', 1)],
    ['Copper plates', line(2, 'Copper plates', 1)],
    ['C', line(3, 'C', 1)],
  ]);

  it('takes the longest name, each with one rank wherever it comes', () => {
    expect(
      inked('= Copper plates * C + Copper plates', names).map(({ text, line: read, rank }) => [
        text,
        read?.id,
        rank,
      ]),
    ).toEqual([
      ['= ', undefined, undefined],
      ['Copper plates', 2, 0],
      [' * ', undefined, undefined],
      ['C', 3, 1],
      [' + ', undefined, undefined],
      ['Copper plates', 2, 0],
    ]);
  });

  it('finds no name inside a longer word', () => {
    expect(inked('Cx + aC', names)).toEqual([{ text: 'Cx + aC' }]);
  });
});
