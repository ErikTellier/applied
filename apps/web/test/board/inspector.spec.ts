// The inspector's state and changes (docs/specs/inspector.md, criteria 1 to 3): the count, the
// name and the common values of the bricks selected, `mixed` when they differ, the same state for
// a moved brick; one `update` per brick whose value differs; a larger text size growing the
// height, within MAX_BRICK_SIDE; duplicates offset, ordered, referenced, within the extent.
import { BORDER_NONE, BORDER_THICK, BORDER_THIN, MAX_BRICK_SIDE } from '@applied/contracts/brick';
import { BOARD_EXTENT, type BrickFields } from '@applied/contracts/change';
import {
  DUPLICATE_OFFSET,
  duplicates,
  inspectorEdits,
  type Picked,
} from '../../src/board/inspector-edits.js';
import { inspectorStateOf, sameInspectorState } from '../../src/board/inspector-state.js';
import { textHeight } from '../../src/board/text-layout.js';

// Every character half a font size wide
const measure = (text: string): number => Array.from(text).length * 0.5;

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  x: 100,
  y: 200,
  width: 176,
  height: 72,
  fill: 2,
  border: BORDER_THIN,
  dashed: false,
  text: 'API passerelle\nen HTTPS',
  textSize: 1,
  ...changes,
});

describe('inspectorStateOf', () => {
  it('shows nothing for no brick', () => {
    expect(inspectorStateOf([])).toBeUndefined();
  });

  it('names one brick by the first line of its text', () => {
    expect(inspectorStateOf([brick()])).toEqual({
      count: 1,
      name: 'API passerelle',
      fill: 2,
      border: BORDER_THIN,
      dashed: false,
      textSize: 1,
      bordered: true,
    });
    expect(inspectorStateOf([brick({ text: '' })])?.name).toBe('');
  });

  it('gives the common values of several, mixed where they differ', () => {
    const state = inspectorStateOf([
      brick(),
      brick({ fill: 4, border: BORDER_NONE, text: 'Autre' }),
    ]);

    expect(state).toEqual({
      count: 2,
      name: undefined,
      fill: 'mixed',
      border: 'mixed',
      dashed: false,
      textSize: 1,
      bordered: true,
    });
    expect(inspectorStateOf([brick({ border: BORDER_NONE })])?.bordered).toBe(false);
  });

  it('is the same for a brick moved or resized', () => {
    expect(
      sameInspectorState(
        inspectorStateOf([brick()]),
        inspectorStateOf([brick({ x: 500, y: -40, width: 300, height: 120 })]),
      ),
    ).toBe(true);
    expect(
      sameInspectorState(inspectorStateOf([brick()]), inspectorStateOf([brick({ fill: 3 })])),
    ).toBe(false);
    expect(sameInspectorState(undefined, inspectorStateOf([brick()]))).toBe(false);
    expect(sameInspectorState(undefined, undefined)).toBe(true);
  });
});

describe('inspectorEdits', () => {
  const picked: Picked[] = [
    { key: '#4', fields: brick() },
    { key: 'n1-1', fields: brick({ fill: 5, border: BORDER_THICK }) },
  ];

  it('updates only the bricks whose value differs', () => {
    expect(inspectorEdits(picked, 'fill', 5, measure)).toEqual([
      { op: 'update', id: 4, fields: { fill: 5 } },
    ]);
    expect(inspectorEdits(picked, 'border', BORDER_NONE, measure)).toEqual([
      { op: 'update', id: 4, fields: { border: BORDER_NONE } },
      { op: 'update', id: 'n1-1', fields: { border: BORDER_NONE } },
    ]);
    expect(inspectorEdits(picked, 'dashed', true, measure)).toHaveLength(2);
  });

  it('changes nothing when every brick has the value', () => {
    expect(inspectorEdits(picked, 'textSize', 1, measure)).toEqual([]);
  });

  it('grows a brick to its text at a larger size, never shrinks it', () => {
    const lines = { key: '#7', fields: brick({ text: 'un\ndeux\ntrois', textSize: 0 }) };
    const [larger] = inspectorEdits([lines], 'textSize', 3, measure);
    const needed = textHeight('un\ndeux\ntrois', 3, 176, measure);

    expect(needed).toBeGreaterThan(72);
    expect(larger).toEqual({ op: 'update', id: 7, fields: { textSize: 3, height: needed } });

    const tall = { key: '#8', fields: brick({ height: 400, textSize: 3 }) };
    expect(inspectorEdits([tall], 'textSize', 0, measure)).toEqual([
      { op: 'update', id: 8, fields: { textSize: 0 } },
    ]);
  });

  it('keeps the height within MAX_BRICK_SIDE, and leaves it without the font', () => {
    const long = { key: '#9', fields: brick({ text: 'mot '.repeat(400), textSize: 0 }) };

    expect(inspectorEdits([long], 'textSize', 3, measure)).toEqual([
      { op: 'update', id: 9, fields: { textSize: 3, height: MAX_BRICK_SIDE } },
    ]);
    expect(inspectorEdits([long], 'textSize', 3, undefined)).toEqual([
      { op: 'update', id: 9, fields: { textSize: 3 } },
    ]);
  });
});

describe('duplicates', () => {
  it('copies each brick right and down, in drawing order, with references of the page', () => {
    let n = 0;
    const ref = () => `c-${String((n += 1))}`;
    const made = duplicates(
      [
        { key: 'n1-2', fields: brick({ x: 0 }) },
        { key: '#30', fields: brick({ x: 30 }) },
        { key: '#4', fields: brick({ x: 4 }) },
      ],
      ref,
    );

    expect(made.map((change) => [change.ref, change.brick.x, change.brick.y])).toEqual([
      ['c-1', 4 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
      ['c-2', 30 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
      ['c-3', 0 + DUPLICATE_OFFSET, 200 + DUPLICATE_OFFSET],
    ]);
    expect(made[0]?.brick).toMatchObject({ fill: 2, text: 'API passerelle\nen HTTPS' });
  });

  it('makes no copy out of the board extent', () => {
    const edge = BOARD_EXTENT - MAX_BRICK_SIDE;

    expect(duplicates([{ key: '#1', fields: brick({ x: edge - 10 }) }], () => 'c')).toEqual([]);
    expect(duplicates([{ key: '#1', fields: brick({ x: edge - 20 }) }], () => 'c')).toHaveLength(1);
  });
});
