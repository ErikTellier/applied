// A batch of changes (docs/specs/live-layer.md, criterion 1): a create or update within the
// brick's limits passes, rounded to the chunks' step; one out of them fails, naming the field.
import { ORDER_TOP, SHAPE_CARD, SHAPE_FRAME, SHAPE_RECTANGLE } from '../src/board.brick.js';
import { brickRule, ChangeError, MAX_BATCH, parseChanges } from '../src/board.change.js';

const brick = {
  x: 100.01,
  y: -50,
  width: 120,
  height: 60,
  fill: 2,
  border: 1,
  dashed: false,
  text: 'Requête',
  textSize: 0,
};

// The path of the error a batch throws, or undefined when it passes
const refused = (changes: unknown): string | undefined => {
  try {
    parseChanges({ changes });
    return undefined;
  } catch (error) {
    if (error instanceof ChangeError) {
      return error.path;
    }

    throw error;
  }
};

describe('parseChanges', () => {
  it('passes creates, updates and deletes within the limits, rounded to 1/32 unit', () => {
    const changes = parseChanges({
      changes: [
        { op: 'create', ref: 'a', brick },
        { op: 'update', id: 7, fields: { width: 32_000, text: '' } },
        { op: 'delete', id: 8 },
      ],
    });

    expect(changes).toEqual([
      // A create without a shape makes a centred rectangle in Ink that follows its text, on top
      {
        op: 'create',
        ref: 'a',
        brick: {
          ...brick,
          x: 100,
          shape: 0,
          handSized: false,
          color: 0,
          align: 0,
          points: '',
          order: ORDER_TOP,
          groups: [],
          angle: 0,
          locked: false,
          image: '',
        },
      },
      { op: 'update', id: 7, fields: { width: 32_000, text: '' } },
      { op: 'delete', id: 8 },
    ]);
  });

  it('refuses a value out of the limits, naming it', () => {
    expect(refused([{ op: 'update', id: 1, fields: { width: 0 } }])).toBe('0.fields.width');
    expect(refused([{ op: 'create', ref: 'a', brick: { ...brick, width: 1 } }])).toBeUndefined();
    expect(refused([{ op: 'update', id: 1, fields: { height: 32_001 } }])).toBe('0.fields.height');
    expect(refused([{ op: 'update', id: 1, fields: { fill: 255 } }])).toBe('0.fields.fill');
    expect(refused([{ op: 'update', id: 1, fields: { order: -1 } }])).toBe('0.fields.order');
    expect(refused([{ op: 'update', id: 1, fields: { order: 2 ** 22 } }])).toBe('0.fields.order');
    expect(refused([{ op: 'update', id: 1, fields: { border: 1.5 } }])).toBe('0.fields.border');
    expect(refused([{ op: 'update', id: 1, fields: { x: 2 ** 18 } }])).toBe('0.fields.x');
    expect(refused([{ op: 'update', id: 1, fields: { text: 'a'.repeat(5001) } }])).toBe(
      '0.fields.text',
    );
    expect(refused([{ op: 'update', id: 1, fields: { text: 'é'.repeat(5000) } }])).toBeUndefined();
  });

  it('refuses an unknown field or operation, a missing field, a bad id', () => {
    expect(refused([{ op: 'update', id: 1, fields: { colour: 1 } }])).toBe('0.fields.colour');
    // A name every object has is no field either
    expect(refused([{ op: 'update', id: 1, fields: { toString: 1 } }])).toBe('0.fields.toString');
    expect(refused([{ op: 'update', id: 1, fields: {} }])).toBe('0.fields');
    expect(refused([{ op: 'move', id: 1 }])).toBe('0.op');
    expect(refused([{ op: 'create', ref: 'a', brick: { ...brick, text: undefined } }])).toBe(
      '0.brick.text',
    );
    expect(refused([{ op: 'delete', id: 0 }])).toBe('0.id');
    expect(refused([{ op: 'delete', id: 1, extra: true }])).toBe('0.extra');
  });

  it('refuses a batch empty or too long', () => {
    expect(refused([])).toBe('changes');
    expect(refused(Array.from({ length: MAX_BATCH + 1 }, () => ({ op: 'delete', id: 1 })))).toBe(
      'changes',
    );
    expect(() => parseChanges(null)).toThrow(ChangeError);
  });
});

describe('insides', () => {
  const frame = { ...brick, shape: 5, fill: 0 };

  it("passes a card's inside and its scale, and leaves them out of a create without them", () => {
    const [made] = parseChanges({
      changes: [
        { op: 'create', ref: 'a', brick: { ...frame, shape: 9, inside: 7, insideScale: 0.1 } },
      ],
    });
    expect(made).toMatchObject({ brick: { inside: 7, insideScale: Math.fround(0.1) } });

    const [plain] = parseChanges({ changes: [{ op: 'create', ref: 'a', brick: frame }] });
    expect(plain && 'brick' in plain ? Object.keys(plain.brick) : []).not.toContain('inside');
  });

  it('refuses an inside on a brick that is not a card, a card without one, out of range, or a scale out of range', () => {
    expect(refused([{ op: 'create', ref: 'a', brick: { ...brick, inside: 3 } }])).toBe('0.brick');
    expect(refused([{ op: 'create', ref: 'a', brick: { ...frame, inside: 3 } }])).toBe('0.brick');
    expect(refused([{ op: 'create', ref: 'a', brick: { ...frame, shape: 9 } }])).toBe('0.brick');
    expect(refused([{ op: 'update', id: 1, fields: { inside: 2 ** 31 } }])).toBe('0.fields.inside');
    expect(refused([{ op: 'update', id: 1, fields: { insideScale: 1 / 512 } }])).toBe(
      '0.fields.insideScale',
    );
    expect(refused([{ op: 'update', id: 1, fields: { insideScale: 17 } }])).toBe(
      '0.fields.insideScale',
    );
  });

  it('turns a frame and a page card into one another, and neither into another shape', () => {
    const box = { width: 320, height: 200, fill: 0, border: 0 };
    const card = { ...box, shape: SHAPE_CARD, inside: 3 };
    const frame = { ...box, shape: SHAPE_FRAME, inside: 0 };

    expect(brickRule(card, SHAPE_FRAME)).toBeUndefined();
    expect(brickRule(frame, SHAPE_CARD)).toBeUndefined();
    expect(brickRule({ ...box, shape: SHAPE_RECTANGLE }, SHAPE_CARD)).toBe(
      'a frame cannot become another shape, nor another shape a frame',
    );
    expect(brickRule(card, SHAPE_RECTANGLE)).toBe(
      'a frame cannot become another shape, nor another shape a frame',
    );
  });

  it("passes a place in an inside's region, not between the board and the regions", () => {
    expect(refused([{ op: 'update', id: 1, fields: { x: 2 ** 30 + 5, y: 2 ** 30 } }])).toBe(
      undefined,
    );
    expect(refused([{ op: 'update', id: 1, fields: { x: 2 ** 29 } }])).toBe('0.fields.x');
    expect(refused([{ op: 'update', id: 1, fields: { x: 2 ** 31 } }])).toBe('0.fields.x');
  });
});
