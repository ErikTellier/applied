// Bricks through the clipboard (docs/specs/copy-paste.md, criteria 1 to 3): written then read
// back the same, in drawing order; a text not marked, of another version, broken or whose bricks
// are all refused gives none; a paste keeps the layout, centred on the point, within the board's
// extent; a text from elsewhere pasted as one brick holding it, grown to it, cut at 500. Version 2
// carries the arrows (docs/specs/arrows.md, criterion 6): anchored to the copies of their bricks,
// free elsewhere, moved with the group.
import { MAX_USUAL_SIDE, MAX_TEXT_LENGTH, ORDER_TOP, SHAPE_FRAME } from '@applied/contracts/brick';
import { BOARD_EXTENT, type BrickFields } from '@applied/contracts/change';
import { HEAD_ARROW, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import type { PageArrow } from '../../src/board/arrows.js';
import {
  CLIPBOARD_TYPE,
  CLIPBOARD_VERSION,
  fromClipboard,
  pasted,
  pastedText,
  pastedWith,
  readClipboard,
  toClipboard,
} from '../../src/board/clipboard.js';
import { CLICK_HEIGHT, CLICK_WIDTH } from '../../src/board/click-sizes.js';
import type { Measure } from '../../src/board/text-layout.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 2,
  border: 1,
  dashed: true,
  text: 'Un',
  textSize: 2,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
  ...changes,
});

// Every character half a font size wide
const measure: Measure = (text) => Array.from(text).length * 0.5;

const refs = () => {
  let n = 0;
  return () => `p-${String((n += 1))}`;
};

describe('toClipboard and fromClipboard', () => {
  it('write the bricks in drawing order and read them back the same', () => {
    const one = brick({ x: 100, text: 'Un' });
    const two = brick({ x: 300, y: 40, text: 'Deux' });
    const three = brick({ x: 500, text: 'Trois' });
    const text = toClipboard([
      { key: 'n-1', fields: three },
      { key: '#9', fields: two },
      { key: '#2', fields: one },
    ]);

    expect(JSON.parse(text)).toMatchObject({ type: CLIPBOARD_TYPE, version: CLIPBOARD_VERSION });
    expect(fromClipboard(text)).toEqual([one, two, three]);
  });

  it('keep the name given to a brick, and its being hidden', () => {
    const named = brick({ name: 'Button', hidden: true });
    expect(fromClipboard(toClipboard([{ key: '#1', fields: named }]))).toEqual([named]);
  });

  it('keep the looks of a text and the pins of a child, its frame copied with it', () => {
    const frame = brick({ shape: SHAPE_FRAME, width: 400, height: 300 });
    const child = brick({
      x: 20,
      y: 20,
      order: 1,
      styleMore: 'spacing:20 case:upper valign:bottom lines:2',
      layoutMore: 'pins:end,both',
    });
    const copied = fromClipboard(
      toClipboard(
        [
          { key: '#1', fields: frame },
          { key: '#2', fields: child },
        ],
        [],
        (key) => (key === '#2' ? '#1' : undefined),
      ),
    );

    expect(copied?.[1]).toMatchObject({
      parent: '0',
      styleMore: child.styleMore,
      layoutMore: child.layoutMore,
    });
  });

  it('give none for a text not marked, another version, broken JSON or bricks all refused', () => {
    expect(fromClipboard('Bonjour')).toBeUndefined();
    expect(fromClipboard('{"bricks": []')).toBeUndefined();
    expect(fromClipboard(JSON.stringify({ bricks: [brick()] }))).toBeUndefined();
    expect(
      fromClipboard(JSON.stringify({ type: CLIPBOARD_TYPE, version: 7, bricks: [brick()] })),
    ).toBeUndefined();
    // Version 1, before the arrows, still read
    expect(
      fromClipboard(JSON.stringify({ type: CLIPBOARD_TYPE, version: 1, bricks: [brick()] })),
    ).toEqual([brick()]);
    expect(
      fromClipboard(
        JSON.stringify({ type: CLIPBOARD_TYPE, version: 1, bricks: [{ x: 1 }, 'brique'] }),
      ),
    ).toBeUndefined();

    // A brick refused left out, the others kept
    expect(
      fromClipboard(
        JSON.stringify({
          type: CLIPBOARD_TYPE,
          version: 1,
          bricks: [brick({ fill: 255 }), brick({ text: 'Gardée' })],
        }),
      ),
    ).toEqual([brick({ text: 'Gardée' })]);
  });
});

describe('pasted', () => {
  it('keeps the layout and the order, the centre of the group at the point', () => {
    const bricks = [brick({ x: 0, y: 0 }), brick({ x: 200, y: 100, width: 100, height: 100 })];
    // The group: (0, 0) to (300, 200), its centre (150, 100)
    const made = pasted(bricks, { x: 1_150, y: 2_100 }, refs());

    expect(made).toEqual([
      // On top, in their order (docs/specs/stacking-order.md)
      { op: 'create', ref: 'p-1', brick: { ...bricks[0], x: 1_000, y: 2_000, order: ORDER_TOP } },
      { op: 'create', ref: 'p-2', brick: { ...bricks[1], x: 1_200, y: 2_100, order: ORDER_TOP } },
    ]);
    expect(pasted([], { x: 0, y: 0 }, refs())).toEqual([]);
  });

  it('shifts the group within the board’s extent near its edges', () => {
    const bricks = [brick({ x: 0, y: 0 }), brick({ x: 400, y: 0 })];
    const last = BOARD_EXTENT - MAX_USUAL_SIDE;

    const right = pasted(bricks, { x: BOARD_EXTENT, y: 0 }, refs());
    expect(right.map((made) => made.brick.x)).toEqual([last - 400, last]);

    const left = pasted(bricks, { x: -BOARD_EXTENT, y: -BOARD_EXTENT }, refs());
    expect(left.map((made) => [made.brick.x, made.brick.y])).toEqual([
      [-BOARD_EXTENT, -BOARD_EXTENT],
      [-BOARD_EXTENT + 400, -BOARD_EXTENT],
    ]);
  });
});

describe('pastedText', () => {
  it('makes one brick as a click draws it, holding the text, centred, grown to its lines', () => {
    const short = pastedText('Bonjour', { x: 500, y: 300 }, refs(), measure);
    expect(short).toMatchObject({
      op: 'create',
      ref: 'p-1',
      brick: {
        x: 500 - CLICK_WIDTH / 2,
        y: 300 - CLICK_HEIGHT / 2,
        width: CLICK_WIDTH,
        height: CLICK_HEIGHT,
        text: 'Bonjour',
      },
    });

    const long = pastedText('mot '.repeat(60), { x: 0, y: 0 }, refs(), measure);
    const height = long?.brick.height ?? 0;
    expect(height).toBeGreaterThan(CLICK_HEIGHT);
    expect(long?.brick.y).toBe(-height / 2);
  });

  it('cuts a text at MAX_TEXT_LENGTH code points, keeps its line breaks, and pastes no spaces alone', () => {
    const made = pastedText('é'.repeat(MAX_TEXT_LENGTH + 100), { x: 0, y: 0 }, refs(), measure);
    expect(Array.from(made?.brick.text ?? '')).toHaveLength(MAX_TEXT_LENGTH);
    expect(pastedText('a\r\nb', { x: 0, y: 0 }, refs(), measure)?.brick.text).toBe('a\nb');
    expect(pastedText('  \n ', { x: 0, y: 0 }, refs(), measure)).toBeUndefined();
  });
});

describe('arrows through the clipboard', () => {
  const end = (brick: string | null, side: number, x = 0, y = 0): PageArrow['start'] => ({
    brick,
    side,
    at: 0.5,
    x,
    y,
  });
  const arrow = (start: PageArrow['start'], to: PageArrow['start']): PageArrow => ({
    locked: false,
    start,
    end: to,
    width: 1,
    dashed: false,
    startHead: 0,
    endHead: HEAD_ARROW,
    route: 0,
    bends: [250, 25, 250, 225],
    text: '',
    textSize: 1,
    labelAt: 0.5,
    color: 0,
    groups: [],
  });

  it('pastes an arrow between two bricks copied onto their copies, another free', () => {
    const a = brick({ x: 0, y: 0 });
    const b = brick({ x: 400, y: 200 });
    const text = toClipboard(
      [
        { key: '#2', fields: b },
        { key: '#1', fields: a },
      ],
      [
        {
          key: 'a#1',
          fields: arrow(end('#1', SIDE_E), end('#2', SIDE_W)),
          ends: [100, 25, 400, 225],
        },
        // To a brick not copied: free where it was
        {
          key: 'a#2',
          fields: arrow(end('#1', SIDE_E), end('#7', SIDE_W)),
          ends: [100, 25, 900, 25],
        },
      ],
    );
    const clipped = readClipboard(text);

    expect(clipped?.bricks).toEqual([a, b]);
    expect(clipped?.arrows.map((copied) => copied.on)).toEqual([
      [0, 1],
      [0, null],
    ]);

    const made = pastedWith(
      { bricks: clipped?.bricks ?? [], arrows: clipped?.arrows ?? [] },
      { x: 2000, y: 1000 },
      refs(),
    );
    const [ca, cb] = made.bricks;
    const [between, loose] = made.arrows;
    const dx = (ca?.brick.x ?? 0) - a.x;
    const dy = (ca?.brick.y ?? 0) - a.y;

    expect(between?.arrow.start.brick).toBe(ca?.ref);
    expect(between?.arrow.end.brick).toBe(cb?.ref);
    expect(between?.arrow.bends).toEqual([250 + dx, 25 + dy, 250 + dx, 225 + dy]);
    expect(loose?.arrow.start.brick).toBe(ca?.ref);
    expect(loose?.arrow.end).toMatchObject({ brick: null, x: 900 + dx, y: 25 + dy });
    expect(loose?.ref).toMatch(/^a:/);
  });

  it('drops the anchor of an end whose brick was refused', () => {
    const text = JSON.stringify({
      type: CLIPBOARD_TYPE,
      version: CLIPBOARD_VERSION,
      bricks: [brick({ fill: 255 })],
      arrows: [
        {
          arrow: arrow(end(null, SIDE_E, 10, 20), end(null, SIDE_W, 300, 20)),
          on: [0, null],
        },
      ],
    });

    expect(readClipboard(text)?.arrows[0]?.on).toEqual([null, null]);
    expect(fromClipboard(text)).toBeUndefined();
  });

  it('reads an arrow of version 2, its offsets dropped', () => {
    const fields: Partial<PageArrow> = arrow(end(null, SIDE_E, 10, 20), end(null, SIDE_W, 300, 20));
    delete fields.bends;
    const text = JSON.stringify({
      type: CLIPBOARD_TYPE,
      version: 2,
      bricks: [brick({})],
      arrows: [{ arrow: { ...fields, offsets: [null, 150, null] }, on: [0, null] }],
    });

    expect(readClipboard(text)?.arrows[0]?.arrow.bends).toEqual([]);
  });
});
