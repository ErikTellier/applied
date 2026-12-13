// The arrows' labels (docs/specs/arrow-text.md): laid out and wrapped at LABEL_MAX_WIDTH, placed
// on the route at their place along it and kept clear of the heads, the line cut around them, part
// of the arrow's hit area; written through the selection (a double click, Enter), slid along the
// route by a drag, sized by the inspector, each one step of the history.
import { HEAD_ARROW, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import { gripClearOf, segmentGrip, type SegmentGrip } from '../../src/board/arrow-route.js';
import {
  ARROW_INSTANCE_FLOATS,
  ArrowStore,
  KIND_HEAD,
  KIND_NONE,
  KIND_SEGMENT,
  LABEL_GAP,
  headReach,
  type PageArrow,
} from '../../src/board/arrows.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { arrowInspectorEdits } from '../../src/board/inspector-edits.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';
import { LABEL_MAX_WIDTH, LINE_HEIGHT_RATIO, layoutLabel } from '../../src/board/text-layout.js';

// Half a font size a character: at M (14 units), 7 units a character
const measure = (text: string): number => Array.from(text).length * 0.5;
const M = 14;

// A free arrow from (0, 0) to (400, 0), no head, with a label
const straight = (fields: Partial<PageArrow> = {}): PageArrow => ({
  locked: false,
  role: 0,
  start: { brick: null, side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: null, side: SIDE_W, at: 0.5, x: 400, y: 0 },
  width: 1,
  dashed: false,
  startHead: 0,
  endHead: 0,
  route: 0,
  bends: [],
  text: 'HTTPS',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
  ...fields,
});

// The instances an arrow writes: their kind and their two points
const pieces = (store: ArrowStore, key: string): { kind: number; from: number; to: number }[] => {
  const entry = store.get(key);
  const found: { kind: number; from: number; to: number }[] = [];

  for (let i = 0; i < (entry?.capacity ?? 0); i += 1) {
    const at = ((entry?.first ?? 0) + i) * ARROW_INSTANCE_FLOATS;
    const kind = store.instances[at + 8] ?? KIND_NONE;

    if (kind !== KIND_NONE) {
      found.push({
        kind,
        from: (store.instances[at] ?? 0) + store.origin.x,
        to: (store.instances[at + 2] ?? 0) + store.origin.x,
      });
    }
  }

  return found;
};

// Every size drawn, as from zoom 21 % or so
const ALL_SIZES = 0b1111;

const storeWith = (arrow: PageArrow): ArrowStore => {
  const store = new ArrowStore(() => undefined);
  store.setMeasure(measure);
  store.setDrawnSizes(ALL_SIZES);
  store.put('a#1', 1, arrow, 1);
  store.update();
  return store;
};

describe('layoutLabel', () => {
  it('is as wide as its longest line and as tall as its lines', () => {
    const layout = layoutLabel('HTTPS', 1, measure);

    expect(layout.lines).toEqual(['HTTPS']);
    expect(layout.width).toBe(5 * 7);
    expect(layout.height).toBeCloseTo(M * LINE_HEIGHT_RATIO);
  });

  it('wraps at LABEL_MAX_WIDTH and at each line break, and has no line for spaces alone', () => {
    // 28 characters of 7 units fit in 200
    const layout = layoutLabel(`${'abcd '.repeat(12)}\nfin`, 1, measure);

    expect(layout.width).toBeLessThanOrEqual(LABEL_MAX_WIDTH);
    expect(layout.lines).toEqual([
      'abcd abcd abcd abcd abcd',
      'abcd abcd abcd abcd abcd',
      'abcd abcd',
      'fin',
    ]);
    expect(layoutLabel('   ', 1, measure).lines).toEqual([]);
  });
});

describe('ArrowStore: labels', () => {
  it('lays a label out once the font is known, at its place, the line cut around it', () => {
    const store = new ArrowStore(() => undefined);
    store.put('a#1', 1, straight(), 1);
    store.update();

    // No font yet: no label, the line whole
    expect(store.labelOf('a#1')).toBeUndefined();
    expect(pieces(store, 'a#1')).toHaveLength(1);

    store.setMeasure(measure);
    store.setDrawnSizes(ALL_SIZES);
    store.update();
    const label = store.labelOf('a#1');

    expect(label).toMatchObject({ x: 200, y: 0, cut: true });
    // Two pieces, each stopping LABEL_GAP short of the text
    const half = 35 / 2 + LABEL_GAP;
    expect(pieces(store, 'a#1')).toEqual([
      { kind: KIND_SEGMENT, from: 0, to: 200 - half },
      { kind: KIND_SEGMENT, from: 200 + half, to: 400 },
    ]);
  });

  it('keeps the line whole while its label is not drawn, and cuts it again once it is', () => {
    const store = storeWith(straight());

    // M no longer readable: the line written again whole, not routed again
    store.setDrawnSizes(0b0001);
    store.update();
    expect(pieces(store, 'a#1')).toHaveLength(1);

    store.setDrawnSizes(ALL_SIZES);
    store.update();
    expect(pieces(store, 'a#1')).toHaveLength(2);
  });

  it('keeps a label clear of the ends and the heads', () => {
    const half = 35 / 2 + LABEL_GAP;
    const head = headReach(HEAD_ARROW, 1);

    expect(storeWith(straight({ labelAt: 0 })).labelOf('a#1')?.x).toBe(half);
    expect(storeWith(straight({ labelAt: 1, endHead: HEAD_ARROW })).labelOf('a#1')?.x).toBe(
      400 - half - head,
    );
    // Its head never cut, no piece over the label
    const headed = storeWith(straight({ labelAt: 1, endHead: HEAD_ARROW }));
    const drawn = pieces(headed, 'a#1');
    const right = (headed.labelOf('a#1')?.x ?? 0) + half;

    expect(drawn.at(-1)?.kind).toBe(KIND_HEAD);
    expect(
      drawn.filter((p) => p.kind === KIND_SEGMENT && p.to > half && p.from < right - 0.01),
    ).toEqual([{ kind: KIND_SEGMENT, from: 0, to: right - 2 * half }]);
  });

  it('lies over a route too short for it, which it does not cut', () => {
    const store = storeWith(straight({ end: { ...straight().end, x: 30 } }));

    expect(store.labelOf('a#1')).toMatchObject({ x: 15, cut: false });
    expect(pieces(store, 'a#1')).toHaveLength(1);
  });

  it('follows its route at the same place along it', () => {
    const store = storeWith(straight({ labelAt: 0.25 }));
    store.put('a#1', 1, straight({ labelAt: 0.25, end: { ...straight().end, x: 800 } }), 2);
    store.update();

    expect(store.labelOf('a#1')?.x).toBe(200);
  });

  it('drops a label whose text is emptied', () => {
    const store = storeWith(straight());
    store.put('a#1', 1, straight({ text: '' }), 2);
    store.update();

    expect(store.labelOf('a#1')).toBeUndefined();
    expect(pieces(store, 'a#1')).toHaveLength(1);
  });

  it('gives the place along the route nearest a point, kept clear of the ends', () => {
    const store = storeWith(straight());

    expect(store.labelPlace('a#1', 300, 40)).toBe(0.75);
    expect(store.labelPlace('a#1', -50, 0)).toBe((35 / 2 + LABEL_GAP) / 400);
  });

  it('makes the label part of the arrow: hit on it, held whole by a rectangle', () => {
    const store = storeWith(straight());

    // Off the line, on the label
    expect(store.arrowAt(200, 12, 1)).toBe('a#1');
    expect(store.arrowAt(200, 40, 1)).toBeUndefined();
    // A rectangle around the line but not the label's height
    expect(store.arrowsWithin({ minX: -1, minY: -2, maxX: 401, maxY: 2 })).toEqual([]);
    expect(store.arrowsWithin({ minX: -1, minY: -20, maxX: 401, maxY: 20 })).toEqual(['a#1']);
  });
});

describe('gripClearOf', () => {
  const route = Float64Array.of(0, 0, 400, 0);
  const box = { minX: 170, minY: -14, maxX: 230, maxY: 14 };

  it('slides the grip of a segment past the label it would cover, on the nearer side', () => {
    const grip: SegmentGrip = { x: 0, y: 0, length: 0, vertical: false };
    segmentGrip(grip, route, 2, 0);

    expect(gripClearOf(grip, route, 0, box, 10)).toBe(true);
    expect(grip.x).toBe(160);
  });

  it('leaves no grip on a segment with no room beside the label', () => {
    const short = Float64Array.of(160, 0, 240, 0);
    const grip: SegmentGrip = { x: 0, y: 0, length: 0, vertical: false };
    segmentGrip(grip, short, 2, 0);

    expect(gripClearOf(grip, short, 0, box, 10)).toBe(false);
  });
});

describe('Selection: labels', () => {
  const at = (x: number, y: number): PointerInput => ({
    screen: { x, y },
    board: { x, y },
    scale: 1,
    shift: false,
  });
  const setup = () => {
    const layer = new LiveLayer();
    const editor = new BoardEditor(layer, () => new Promise(() => undefined), {
      now: () => 0,
      setTimeout: () => 0,
    });
    editor.arrows.setMeasure(measure);
    const history = new History(editor);
    const selection = new Selection(layer, history);
    editor.apply([{ op: 'create', kind: 'arrow', ref: 'a:t', arrow: straight({ text: '' }) }]);
    return { editor, history, selection };
  };

  it('writes a label opened by a double click, one step undone at once', () => {
    const { editor, history, selection } = setup();

    selection.doubleClick(at(200, 0));
    expect(selection.editing).toBe('a:t');

    selection.write('H', measure);
    selection.write('HTTPS', measure);
    selection.close();
    expect(editor.arrowOf('a:t')?.text).toBe('HTTPS');
    expect(editor.labelOf('a:t')).toMatchObject({ x: 200, cut: true });

    editor.apply(history.undo(() => 'u')?.changes ?? []);
    expect(editor.arrowOf('a:t')?.text).toBe('');
  });

  it('opens with Enter on an arrow selected alone; an emptied text removes the label', () => {
    const { editor, selection } = setup();
    selection.selectOnly(['a:t']);

    expect(selection.key('Enter', false)).toBe(true);
    selection.write('oui', measure);
    selection.write('', measure);
    selection.close();

    expect(editor.labelOf('a:t')).toBeUndefined();
  });

  it('keeps the text open on a press on its label, closes it elsewhere', () => {
    const { selection } = setup();
    selection.doubleClick(at(200, 0));
    selection.write('HTTPS', measure);

    selection.press(at(205, 5));
    expect(selection.editing).toBe('a:t');

    selection.press(at(200, 300));
    expect(selection.editing).toBeUndefined();
  });

  it('slides the label of the arrow selected along its route, the route kept, one step', () => {
    const { editor, history, selection } = setup();
    editor.apply([{ op: 'update', kind: 'arrow', id: 'a:t', fields: { text: 'HTTPS' } }]);
    selection.selectOnly(['a:t']);

    selection.press(at(200, 5));
    selection.move(at(260, 30));
    selection.move(at(300, 30));
    selection.release(at(300, 30));

    expect(editor.arrowOf('a:t')?.labelAt).toBe(0.75);
    expect(editor.arrowOf('a:t')?.end).toMatchObject({ x: 400, y: 0 });

    editor.apply(history.undo(() => 'u')?.changes ?? []);
    expect(editor.arrowOf('a:t')?.labelAt).toBe(0.5);
  });

  it('sets the labels’ size from the inspector, where it differs', () => {
    const picked = [
      { key: 'a#1', fields: straight() },
      { key: 'a#2', fields: straight({ textSize: 3 }) },
    ];

    expect(arrowInspectorEdits(picked, 'arrowTextSize', 3)).toEqual([
      { op: 'update', kind: 'arrow', id: 1, fields: { textSize: 3 } },
    ]);
  });
});
