// The inspector's changes of a look past the columns (docs/specs/inspector-looks.md): each brick
// keeps what the press does not touch, and one that does not change is not written.
import type { BrickFields } from '@applied/contracts/change';
import { styleEdits } from '../../src/board/style-edits.js';

const brick = (key: string, fields: Partial<BrickFields>) => ({
  key,
  fields: { fill: 1, locked: false, ...fields } as BrickFields,
});

describe('styleEdits', () => {
  it('changes one setting of each brick and keeps the others', () => {
    const bricks = [
      brick('#1', {}),
      brick('#2', { styleMore: 'sides:b spacing:6' }),
      brick('#3', { styleMore: 'opacity:40' }),
      brick('#4', { locked: true }),
    ];

    expect(styleEdits(bricks, (style) => ({ style: { ...style, opacity: 40 } }))).toEqual([
      { op: 'update', id: 1, fields: { styleMore: 'opacity:40' } },
      { op: 'update', id: 2, fields: { styleMore: 'sides:b opacity:40 spacing:6' } },
    ]);
  });

  it('gives the empty text back, and sets a column with the look', () => {
    const bricks = [brick('#1', { styleMore: 'opacity:40' })];

    expect(
      styleEdits(bricks, (style) => ({
        style: { ...style, opacity: undefined },
        fields: { fill: 3 },
      })),
    ).toEqual([{ op: 'update', id: 1, fields: { styleMore: '', fill: 3 } }]);
    expect(styleEdits(bricks, () => undefined)).toEqual([]);
  });
});
