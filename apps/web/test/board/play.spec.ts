// Playing the screens (docs/specs/variables-and-prefabs.md, step 5), away from the GPU: the session's
// screens, Back and the frames opened over; how far a frame scrolls; where a frame opened over lies;
// what a transition shows; which link a press meets; and the scroll as the clips' table holds it, a
// shift by slot that Fixed and Sticky children read their own way, with nothing worked out on the
// board.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { formatMore, isLayoutMore, parseMore } from '@applied/contracts/layout-more';
import { CLIP_CELL, CLIP_FLOATS, ClipTable } from '../../src/board/clips.js';
import { bricksMeeting } from '../../src/board/hit-test.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import {
  clampScroll,
  fitScale,
  isPlayable,
  laidOver,
  LinkIndex,
  linkAt,
  momentOf,
  overlayPlace,
  PlaySession,
  scrollRange,
  type PlayLink,
} from '../../src/board/play.js';

const fields = (x: number, y: number, width: number, height: number, more = {}): BrickFields => ({
  x,
  y,
  width,
  height,
  fill: 2,
  border: 1,
  dashed: false,
  text: 'Row',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 5_000,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  ...more,
});

const frame = (x: number, y: number, width: number, height: number, more = {}): BrickFields =>
  fields(x, y, width, height, { shape: SHAPE_FRAME, order: 10, ...more });

const rect = (minX: number, minY: number, maxX: number, maxY: number) => ({
  minX,
  minY,
  maxX,
  maxY,
});

describe('the layout settings of Play', () => {
  it('writes and reads a scroll, its start and a stay, in their place', () => {
    const text = formatMore({ pins: ['end', 'start'], scroll: 'xy', scrollX: 0, scrollY: 300 });
    expect(text).toBe('pins:end,start scroll:xy sy:300');
    expect(parseMore(text)).toMatchObject({ scroll: 'xy', scrollY: 300 });
    expect(formatMore({ stay: 'sticky' })).toBe('stay:sticky');
    expect(isLayoutMore('stay:fixed scroll:y')).toBe(false);
    expect(isLayoutMore('scroll:z')).toBe(false);
  });
});

describe('a session', () => {
  it('goes to screens, opens frames over them, and goes back the way it came', () => {
    const session = new PlaySession('#1');
    expect(session.canBack).toBe(false);

    session.go('#2');
    session.open('#9');
    expect(session.top).toBe('#9');
    expect(session.canBack).toBe(true);

    // Back closes the frame opened last, then goes to the screen before
    expect(session.back()).toBe('closed');
    expect(session.top).toBe('#2');
    expect(session.back()).toBe('went');
    expect(session.screen).toBe('#1');
    expect(session.back()).toBe('none');

    session.go('#3');
    session.open('#8');
    // Going to a screen closes what was opened over the one before
    session.go('#4');
    expect(session.overlays).toEqual([]);
    session.restart();
    expect(session.screen).toBe('#1');
    expect(session.canBack).toBe(false);
  });
});

describe('scrolling', () => {
  it('reaches what passes the right and bottom edges, along its axes alone', () => {
    const box = rect(0, 0, 400, 800);
    const contents = rect(0, 0, 600, 2_000);

    expect(scrollRange('y', box, contents)).toEqual({ x: 0, y: 1_200 });
    expect(scrollRange('x', box, contents)).toEqual({ x: 200, y: 0 });
    expect(scrollRange('xy', box, contents)).toEqual({ x: 200, y: 1_200 });
    expect(scrollRange(undefined, box, contents)).toEqual({ x: 0, y: 0 });
    expect(clampScroll({ x: -5, y: 5_000 }, { x: 200, y: 1_200 })).toEqual({ x: 0, y: 1_200 });
  });
});

describe('a frame opened over a screen', () => {
  it('lies at its bottom as wide as it is, in its middle otherwise', () => {
    const screen = rect(100, 0, 500, 800);

    expect(overlayPlace(screen, rect(0, 0, 400, 300))).toEqual(rect(100, 500, 500, 800));
    expect(overlayPlace(screen, rect(0, 0, 200, 100))).toEqual(rect(200, 350, 400, 450));
  });
});

describe('a transition', () => {
  it('slides the screen that comes from its side and pushes the other out, or fades', () => {
    expect(momentOf('right', 0)).toMatchObject({ comeX: 1, goX: -0, goAlpha: 1 });
    expect(momentOf('right', 1)).toMatchObject({ comeX: 0, goX: 0, goAlpha: 0 });
    expect(momentOf('down', 0.5).comeY).toBeGreaterThan(0);
    expect(momentOf('down', 0.5).comeY).toBeLessThan(0.5);
    expect(momentOf('fade', 0).goAlpha).toBe(1);
    expect(momentOf('fade', 0.5).goAlpha).toBeLessThan(0.5);
    expect(momentOf('instant', 0)).toMatchObject({ comeX: 0, goAlpha: 0 });
  });

  it('fits the screen in the window, or shows it at its size', () => {
    expect(fitScale(rect(0, 0, 400, 800), { width: 1_000, height: 448 }, 'fit')).toBe(0.5);
    expect(fitScale(rect(0, 0, 400, 800), { width: 1_000, height: 448 }, 'actual')).toBe(1);
  });
});

describe('the variants switched', () => {
  it('are the session’s alone: kept by Back, one a copy, forgotten by Start again', () => {
    const session = new PlaySession('#1');

    expect(session.switches).toBe('');
    session.show('#12', 34);
    session.show('play:12.40', 56);
    session.go('#2');
    session.back();
    expect(session.switches).toBe('12:34,12.40:56');

    session.show('#12', 33);
    expect(session.switches).toBe('12:33,12.40:56');

    session.restart();
    expect(session.switches).toBe('');
  });

  it('are laid over the page: what differs by its id, what the board has not by its path', () => {
    const { x, y } = { x: 10, y: 20 };
    const { bricks, names } = laidOver({
      bricks: [
        { id: 12, brick: { x, y, fill: 7 } },
        { id: 13, brick: null },
        { id: 900, brick: { x, y, parent: 12 }, path: [12, 40] },
        { id: 901, brick: { x, y, parent: 900 }, path: [12, 41] },
      ],
      links: [],
    });

    expect([...bricks.keys()]).toEqual(['#12', '#13', 'play:12.40', 'play:12.41']);
    expect(bricks.get('#12')).toEqual({ x, y, fill: 7, points: '', image: '' });
    expect(bricks.get('#13')).toBeNull();
    expect(bricks.get('play:12.40')?.parent).toBe(12);
    expect(bricks.get('play:12.41')?.parent).toBe('play:12.40');

    // Their links are found by those keys
    const index = new LinkIndex(
      { links: [{ brick: 901, event: 'press', action: 'back' }], starts: {} },
      names,
    );
    expect([...index.keys]).toEqual(['play:12.41']);
    expect(index.at('play:12.41')?.press?.action).toBe('back');
    expect(index.of(901)).toBe(index.at('play:12.41'));
  });
});

describe('the links', () => {
  const link = (brick: number, more: Partial<PlayLink> = {}): PlayLink => ({
    brick,
    event: 'press',
    action: 'screen',
    target: 9,
    ...more,
  });

  it('are found by their object, those that lead nowhere passed over by Play', () => {
    const index = new LinkIndex({
      links: [link(1), link(1, { event: 'hover', action: 'back' }), link(2, { broken: true })],
      starts: { '3': 7 },
    });

    expect(index.of(1)?.hover?.action).toBe('back');
    expect(isPlayable(index.of(1)?.press)).toBe(true);
    expect(isPlayable(index.of(2)?.press)).toBe(false);
    expect(isPlayable(link(4, { action: 'variant', broken: true }))).toBe(false);
    expect(isPlayable(link(4, { action: 'variant', instance: 4, original: 6 }))).toBe(true);
    expect(index.startOf(3)).toBe(7);
    expect(index.startOf(4)).toBeUndefined();
  });

  it('meet a press on the one drawn on top, where it is seen', () => {
    const linked = [
      { key: '#1', box: rect(0, 0, 100, 100), seen: () => true, rank: 1 },
      { key: '#2', box: rect(50, 50, 150, 150), seen: () => true, rank: 2 },
      { key: '#3', box: rect(60, 60, 70, 70), seen: () => false, rank: 3 },
    ];

    expect(linkAt(linked, 65, 65)?.key).toBe('#2');
    expect(linkAt(linked, 10, 10)?.key).toBe('#1');
    expect(linkAt(linked, 300, 300)).toBeUndefined();
  });
});

describe('a frame that scrolls, in the clips table', () => {
  it('shifts what it holds by one value, through the frames in it, not one brick written', () => {
    const table = new ClipTable();
    table.setFrame('#1', frame(0, 0, 400, 800, { clip: true, layoutMore: 'scroll:y' }));
    table.setFrame('#2', frame(0, 1_000, 400, 300, { parent: 1, clip: true }));
    const list = table.slotOf(1);
    const inner = table.slotOf(2);
    table.refresh();

    // On the board: nothing scrolls, nothing is worked out
    expect(table.scrolling).toBe(0);
    expect(table.shiftOf(list)).toEqual({ x: 0, y: 0 });

    table.scroll('#1', 0, 250);
    table.refresh();
    expect(table.scrolling).toBe(1);
    expect(table.reach).toBe(250);
    expect(table.shiftOf(list)).toEqual({ x: 0, y: -250 });
    expect(table.shiftOf(inner)).toEqual({ x: 0, y: -250 });
    expect(table.data[(inner - 1) * CLIP_FLOATS + 13]).toBe(-250);
    // The inner frame's outline is drawn where it is shifted to, the outer one's where it lies
    expect(table.data[(inner - 1) * CLIP_FLOATS + 3]).toBe(1_000 - 250);
    expect(table.data[(list - 1) * CLIP_FLOATS + 3]).toBe(0);
    expect(table.clipsOf(inner).map((clip) => clip.minY)).toEqual([750, 0]);
    expect(table.scrollOf('#1')).toEqual({ x: 0, y: 250 });

    // Closed: every shift back to 0
    table.unscroll();
    table.refresh();
    expect(table.shiftOf(inner)).toEqual({ x: 0, y: 0 });
    expect(table.data[(inner - 1) * CLIP_FLOATS + 3]).toBe(1_000 % CLIP_CELL);
  });

  it('tells the shift of a first scroll at once, before the table is sent', () => {
    const table = new ClipTable();
    table.setFrame('#1', frame(0, 0, 400, 800, { clip: true, layoutMore: 'scroll:y' }));
    const list = table.slotOf(1);
    table.refresh();

    // What the pictures and the icons out of view are left out by, read before the frame's refresh
    table.scroll('#1', 0, 250);
    expect(table.shiftOf(list)).toEqual({ x: 0, y: -250 });
    table.unscroll();
    expect(table.shiftOf(list)).toEqual({ x: 0, y: 0 });
  });

  it('keeps a Fixed child in place and a Sticky one at the top edge once it meets it', () => {
    const table = new ClipTable();
    table.setFrame('#1', frame(0, 0, 400, 800, { clip: true, layoutMore: 'scroll:y' }));
    const header = table.slotFor(
      '#5',
      fields(0, 0, 400, 60, { parent: 1, layoutMore: 'stay:fixed' }),
    );
    const title = table.slotFor(
      '#6',
      fields(0, 300, 400, 40, { parent: 1, layoutMore: 'stay:sticky' }),
    );
    const row = table.slotFor('#7', fields(0, 500, 400, 40, { parent: 1 }));

    table.scroll('#1', 0, 100);
    table.refresh();
    expect(table.shiftOf(header)).toEqual({ x: 0, y: 0 });
    expect(table.shiftOf(title)).toEqual({ x: 0, y: -100 });
    expect(table.shiftOf(row)).toEqual({ x: 0, y: -100 });

    // Past its place: it stays at the frame's top
    table.scroll('#1', 0, 450);
    table.refresh();
    expect(table.shiftOf(title)).toEqual({ x: 0, y: -300 });
    expect(table.shiftOf(row)).toEqual({ x: 0, y: -450 });
    // The Fixed and Sticky children are still clipped by their frame
    expect(table.clipsOf(header)).toHaveLength(1);
  });

  it('is met where it is drawn by what the browser places', () => {
    const layer = new LiveLayer();
    layer.put('#1', 1, frame(0, 0, 400, 800, { clip: true, layoutMore: 'scroll:y' }), 0);
    layer.put('#2', 2, fields(0, 900, 400, 40, { parent: 1 }), 0);

    expect(bricksMeeting(layer, rect(0, 600, 400, 700)).map((met) => met.key)).toEqual(['#1']);

    layer.clips.scroll('#1', 0, 250);
    const met = bricksMeeting(layer, rect(0, 600, 400, 700));
    expect(met.map((one) => one.key).sort()).toEqual(['#1', '#2']);
    expect(met.find((one) => one.key === '#2')?.y).toBe(650);
  });
});
