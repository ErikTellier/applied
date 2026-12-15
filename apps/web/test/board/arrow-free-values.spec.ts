// The arrows' free values (docs/specs/arrow-free-values.md): a line's own width, its heads and its
// hit test growing with it, its round dots fitted along the route and never cut by the label, a
// label's own size and line height; the inspector's changes; an arrow made before written as it was.
import {
  ARROW_THICK,
  ARROW_THIN,
  decodeArrowColumns,
  encodeArrows,
  HEAD_ARROW,
  HEAD_NONE,
  HEAD_OPEN_ARROW,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  SIDE_E,
  SIDE_W,
} from '@applied/contracts/arrow';
import { HEAD_REACH, headScale } from '../../src/board/arrow-heads.js';
import {
  ARROW_INSTANCE_FLOATS,
  ArrowStore,
  arrowLabelLayout,
  KIND_HEAD,
  KIND_NONE,
  LABEL_GAP,
  LINE_DASHED,
  LINE_DOTTED,
  LINE_SOLID,
  smallestLabel,
  strokeWidth,
  type PageArrow,
} from '../../src/board/arrows.js';
import { arrowInspectorEdits } from '../../src/board/inspector-edits.js';
import { arrowInspectorStateOf } from '../../src/board/inspector-state.js';
import { layoutLabel, readable } from '../../src/board/text-layout.js';

// Half a font size a character
const measure = (text: string): number => Array.from(text).length * 0.5;

// A free straight line from (0, 0) to (400, 0), no head
const arrow = (fields: Partial<PageArrow> = {}): PageArrow => ({
  locked: false,
  start: { brick: null, side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: null, side: SIDE_W, at: 0.5, x: 400, y: 0 },
  width: ARROW_THIN,
  dashed: false,
  startHead: HEAD_NONE,
  endHead: HEAD_NONE,
  route: ROUTE_ELBOW,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
  ...fields,
});

const storeWith = (fields: PageArrow): ArrowStore => {
  const store = new ArrowStore(() => undefined);
  store.setMeasure(measure);
  store.setDrawnSizes(0);
  store.put('a#1', 1, fields, 1);
  store.update();
  return store;
};

// The instances an arrow writes, as their floats
const drawn = (store: ArrowStore): number[][] => {
  const entry = store.get('a#1');
  const found: number[][] = [];

  for (let i = 0; i < (entry?.capacity ?? 0); i += 1) {
    const at = ((entry?.first ?? 0) + i) * ARROW_INSTANCE_FLOATS;
    const floats = Array.from(store.instances.subarray(at, at + ARROW_INSTANCE_FLOATS));

    if (floats[8] !== KIND_NONE) {
      found.push(floats);
    }
  }

  return found;
};

// The floats read below
const X0 = 0;
const X1 = 2;
const STEM = 4;
const AT_TIP = 5;
const PHASE = 6;
const WIDTH = 7;
const KIND = 8;
const FLAGS = 9;
const SCALE = 10;
const PERIOD = 11;
const DOTTED = 1_024;

describe('a line’s own width', () => {
  it('is drawn as set, from half a unit to 12, Thin and Thick as before', () => {
    expect(strokeWidth(ARROW_THIN)).toBe(1.5);
    expect(strokeWidth(ARROW_THICK)).toBe(3);

    for (const halves of [1, 2, 24]) {
      const [line] = drawn(storeWith(arrow({ lineWidth: halves })));
      expect(line?.[WIDTH]).toBe(halves / 2);
    }
  });

  it('grows the heads at Thin’s to Thick’s pace, never under Thin’s', () => {
    expect([0.5, 1.5, 3, 12].map(headScale)).toEqual([1, 1, 1.25, 2.75]);

    const pieces = drawn(storeWith(arrow({ lineWidth: 24, endHead: HEAD_ARROW })));
    const head = pieces.find((piece) => piece[KIND] === KIND_HEAD);
    expect(head?.[SCALE]).toBe(2.75);
    expect(head?.[PERIOD]).toBeCloseTo((HEAD_REACH[HEAD_ARROW] ?? 0) * 2.75);
    // The line stops at the grown head's back
    expect(pieces[0]?.[X1]).toBeCloseTo(400 - 10 * 2.75);
  });

  it('is picked on its whole width, at any zoom', () => {
    const wide = storeWith(arrow({ lineWidth: 24 }));
    expect(wide.arrowAt(200, 5.9, 0.1)).toBe('a#1');
    expect(wide.arrowAt(200, 6.2, 0.1)).toBeUndefined();
    expect(storeWith(arrow()).arrowAt(200, 5.9, 0.1)).toBeUndefined();

    const curve = storeWith(arrow({ lineWidth: 24, route: ROUTE_CURVED }));
    expect(curve.arrowAt(200, 5.9, 0.1)).toBe('a#1');
    expect(wide.hostAt(200, 5.9, 0.1, () => false)?.key).toBe('a#1');
  });
});

describe('a dotted line', () => {
  it('starts and ends with a whole dot, twice its width apart or near it', () => {
    for (const route of [ROUTE_ELBOW, ROUTE_CURVED]) {
      const pieces = drawn(storeWith(arrow({ dashed: true, dotted: true, lineWidth: 8, route })));
      const period = pieces[0]?.[PERIOD] ?? 0;
      expect((pieces[0]?.[FLAGS] ?? 0) & DOTTED).toBe(DOTTED);
      expect((pieces[0]?.[FLAGS] ?? 0) & 1).toBe(0);
      expect(pieces[0]?.[PHASE]).toBe(0);
      expect(Math.abs(period - 8)).toBeLessThan(0.2);
      // 400 units hold a whole number of periods, then a last dot of 4
      const dots = (400 - 4) / period;
      expect(dots).toBeCloseTo(Math.round(dots), 2);
    }
  });

  it('is cut by its label between two dots', () => {
    const fields = { dashed: true, dotted: true, lineWidth: 8, text: 'HTTPS' };
    const [before, after] = drawn(storeWith(arrow(fields)));
    const period = before?.[PERIOD] ?? 1;
    const ends = ((before?.[X1] ?? 0) - 4) / period;
    const starts = (after?.[X0] ?? 0) / period;

    expect(ends).toBeCloseTo(Math.round(ends), 3);
    expect(starts).toBeCloseTo(Math.round(starts), 3);
    expect(before?.[X1]).toBeLessThanOrEqual(200 - 35 / 2 - LABEL_GAP + 0.01);
    expect(after?.[X0]).toBeGreaterThanOrEqual(200 + 35 / 2 + LABEL_GAP - 0.01);
  });

  it('stands clear of a head the line stops at, and runs under an open one', () => {
    const dotted = { dashed: true, dotted: true, lineWidth: 8 };
    const closed = drawn(storeWith(arrow({ ...dotted, endHead: HEAD_ARROW })));
    expect(closed[0]?.[X1]).toBeCloseTo(400 - 12 * headScale(4) - 4);
    const head = closed.find((piece) => piece[KIND] === KIND_HEAD);
    expect((head?.[FLAGS] ?? 0) & DOTTED).toBe(0);

    const open = drawn(storeWith(arrow({ ...dotted, endHead: HEAD_OPEN_ARROW })));
    const openHead = open.find((piece) => piece[KIND] === KIND_HEAD);
    expect((openHead?.[FLAGS] ?? 0) & DOTTED).toBe(DOTTED);
    expect(openHead?.[STEM]).toBe(open[0]?.[PERIOD]);
  });
});

describe('a head and the line under it', () => {
  it('knows where the line stops and its phase at the tip, for a see-through colour', () => {
    const pieces = drawn(storeWith(arrow({ startHead: HEAD_ARROW, endHead: HEAD_ARROW })));
    const [start, end] = pieces.filter((piece) => piece[KIND] === KIND_HEAD);

    expect([start?.[STEM], start?.[AT_TIP]]).toEqual([10, 0]);
    expect([end?.[STEM], end?.[AT_TIP]]).toEqual([10, 400]);
  });
});

describe('a label’s own size', () => {
  it('is laid out at its units and its line height', () => {
    const layout = arrowLabelLayout('HTTPS', 10, 0, measure);
    expect(layout).toEqual(layoutLabel('HTTPS', 10, measure));
    expect(layout).toMatchObject({ fontSize: 10, width: 25 });
    expect(arrowLabelLayout('a\nb', 10, 120, measure)).toMatchObject({
      lineHeight: 12,
      height: 24,
    });
  });

  it('wraps a label over XL where XL does, no word cut for its size', () => {
    const text = 'a payment request';
    const largest = arrowLabelLayout(text, 3, 0, measure);
    const huge = arrowLabelLayout(text, 128, 0, measure);

    expect(huge.lines).toEqual(largest.lines);
    expect(huge.fontSize).toBe(128);
    expect(huge.width).toBeCloseTo((largest.width * 128) / 24);
  });

  it('is drawn from the zoom it can be read at', () => {
    for (const scale of [0.02, 0.1, 0.125, 0.25, 0.3, 1]) {
      for (const size of [0, 1, 2, 3, 8, 24, 100, 128]) {
        const units = [12, 14, 18, 24][size] ?? size;
        expect(units >= smallestLabel(scale)).toBe(readable(size, scale));
      }
    }

    // The line is cut around a label of 40 where one of 14 is not drawn any more
    const store = storeWith(arrow({ text: 'HTTPS', textPx: 40 }));
    store.setDrawnSizes(20);
    store.update();
    expect(drawn(store)).toHaveLength(2);
    store.setDrawnSizes(41);
    store.update();
    expect(drawn(store)).toHaveLength(1);

    const shown: Parameters<ArrowStore['labelsIn']>[1] = [];
    store.labelsIn({ minX: 0, minY: -50, maxX: 400, maxY: 50 }, shown, 41);
    expect(shown).toHaveLength(0);
    expect(store.largestHidden).toBe(40);
  });
});

describe('the store', () => {
  it('keeps an arrow’s own values, read from a change or from a snapshot', () => {
    const own = { lineWidth: 5, textPx: 10, lineHeight: 120, dashed: true, dotted: true };
    expect(storeWith(arrow(own)).get('a#1')?.fields).toEqual(arrow(own));
    expect(storeWith(arrow()).get('a#1')?.fields).toEqual(arrow());

    const store = new ArrowStore(() => undefined);
    const end = (x: number) => ({ brick: null, side: SIDE_E, at: 0.5, x, y: 0 });
    const free = { ...arrow(own), start: end(0), end: end(400) };
    store.loadSnapshot(decodeArrowColumns(encodeArrows([1], [free])), 1, () => false);
    expect(store.get('a#1')?.fields).toMatchObject(own);
  });
});

describe('the inspector', () => {
  const picked = (fields: Partial<PageArrow> = {}) => [{ key: 'a#1', fields: arrow(fields) }];
  const change = (...args: Parameters<typeof arrowInspectorEdits>) =>
    arrowInspectorEdits(...args).map((edit) => ('fields' in edit ? edit.fields : edit));

  it('reads the width and the label’s size in units, and the line’s kind', () => {
    const own = { lineWidth: 5, textPx: 10, dashed: true, dotted: true };
    expect(arrowInspectorStateOf([arrow(own)])).toMatchObject({
      width: 2.5,
      dashed: LINE_DOTTED,
      textPx: 10,
    });
    expect(arrowInspectorStateOf([arrow(), arrow(own)])).toMatchObject({
      width: 'mixed',
      dashed: 'mixed',
      textPx: 'mixed',
    });
  });

  it('sets any width, a preset’s as the preset', () => {
    expect(change(picked(), 'arrowWidth', 1)).toEqual([{ width: ARROW_THIN, lineWidth: 2 }]);
    expect(change(picked(), 'arrowWidth', 12)).toEqual([{ width: ARROW_THICK, lineWidth: 24 }]);
    expect(change(picked({ lineWidth: 2 }), 'arrowWidth', 3)).toEqual([
      { width: ARROW_THICK, lineWidth: 0 },
    ]);
  });

  it('sets the dots and the dashes together', () => {
    const dotted = picked({ dashed: true, dotted: true });
    expect(change(picked(), 'arrowDashed', LINE_DOTTED)).toEqual([{ dashed: true, dotted: true }]);
    expect(change(dotted, 'arrowDashed', LINE_DASHED)).toEqual([{ dashed: true, dotted: false }]);
    expect(change(dotted, 'arrowDashed', LINE_SOLID)).toEqual([{ dashed: false, dotted: false }]);
    expect(change(dotted, 'arrowDashed', LINE_DOTTED)).toEqual([]);
  });

  it('sets any label size, a preset’s as the preset', () => {
    expect(change(picked(), 'arrowTextPx', 10)).toEqual([{ textSize: 0, textPx: 10 }]);
    expect(change(picked(), 'arrowTextPx', 32)).toEqual([{ textSize: 3, textPx: 32 }]);
    expect(change(picked({ textPx: 10 }), 'arrowTextPx', 18)).toEqual([{ textSize: 2, textPx: 0 }]);
  });
});
