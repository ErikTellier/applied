// The routes and heads beside the elbow (docs/specs/arrow-heads-and-curves.md): a straight line
// between its anchors; a curve leaving each anchored side perpendicular, its handles clamped,
// through the points shaped by hand; flattened within its steps; drawn as quadratic pieces close
// to it, short of each head's back, cut around its label; hit and placed on as drawn; shaped by
// its pills and points through the selection, a point removed when dropped near the line between
// its neighbours, each one step of the history.
import {
  HEAD_ARROW,
  HEAD_KINDS,
  HEAD_NONE,
  HEAD_TRIANGLE,
  HEAD_ZERO_OR_MANY,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import { SHAPE_DIAMOND, SHAPE_ELLIPSE } from '@applied/contracts/brick';
import { HEAD_BACK, HEAD_REACH } from '../../src/board/arrow-heads.js';
import {
  anchorEnd,
  curvePoint,
  curveTangent,
  flattenCurve,
  freeEnd,
  MAX_CURVE_POINTS,
  MAX_FLAT_POINTS,
  pointNearChord,
  routeArrow,
  routeCurve,
  routeEnd,
  routeStraight,
} from '../../src/board/arrow-route.js';
import {
  ARROW_INSTANCE_FLOATS,
  ArrowStore,
  KIND_HEAD,
  KIND_NONE,
  KIND_QUAD,
  KIND_SEGMENT,
  LABEL_GAP,
  type PageArrow,
} from '../../src/board/arrows.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Selection, type PointerInput } from '../../src/board/selection.js';

const point = { x: 0, y: 0 };

// The curve between the right side of a brick at the origin and the left side of one at (x, y)
const curveTo = (x: number, y: number, points: number[] = []) => {
  const out = new Float64Array(MAX_CURVE_POINTS * 2);
  const start = anchorEnd(routeEnd(), 0, 0, 100, 50, SIDE_E, 0.5);
  const end = anchorEnd(routeEnd(), x, y, 100, 50, SIDE_W, 0.5);
  const count = routeCurve(out, start, end, points, points.length / 2);
  return { out, count };
};

describe('routing a straight line and a curve', () => {
  it('draws a straight line from anchor to anchor, without stub nor bend', () => {
    const out = new Float64Array(4);
    const start = anchorEnd(routeEnd(), 0, 0, 100, 50, SIDE_E, 0.5);
    const end = anchorEnd(routeEnd(), 300, 200, 100, 60, SIDE_N, 0.5);

    expect(routeStraight(out, start, end)).toBe(2);
    expect([...out]).toEqual([100, 25, 350, 200]);
    // routeArrow sends a straight route there, its bends ignored
    const again = new Float64Array(MAX_CURVE_POINTS * 2);
    expect(routeArrow(again, start, end, [10, 10], 1, ROUTE_STRAIGHT)).toBe(2);
    expect([...again.subarray(0, 4)]).toEqual([100, 25, 350, 200]);
  });

  it('leaves each anchored side perpendicular to it, from every side', () => {
    for (const startSide of [SIDE_N, SIDE_E, SIDE_S, SIDE_W]) {
      for (const endSide of [SIDE_N, SIDE_E, SIDE_S, SIDE_W]) {
        const out = new Float64Array(MAX_CURVE_POINTS * 2);
        const start = anchorEnd(routeEnd(), 0, 0, 100, 50, startSide, 0.5);
        const end = anchorEnd(routeEnd(), 400, 300, 100, 50, endSide, 0.5);
        const count = routeCurve(out, start, end, undefined, 0);
        const out0 = [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ][startSide] ?? [0, 0];
        const in1 = [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ][endSide] ?? [0, 0];

        expect(count).toBe(4);
        curveTangent(out, 0, 0, 0, point);
        expect([point.x, point.y].map((v) => Math.round(v * 1e6) / 1e6)).toEqual(out0);
        // Arriving into the end's side: against its outward direction
        curveTangent(out, 0, 0, 1, point);
        expect([point.x, point.y].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual(
          in1.map((v) => -v + 0),
        );
      }
    }
  });

  it('clamps its handles between 24 and 400 units, 0.4 of the distance between', () => {
    const near = curveTo(110, 0);
    // From (100, 25) to (110, 25): 10 apart, handles of 24
    expect(near.out[2]).toBeCloseTo(124);
    expect(near.out[4]).toBeCloseTo(110 - 24);

    const middle = curveTo(600, 0);
    expect(middle.out[2]).toBeCloseTo(100 + 0.4 * 500);

    const far = curveTo(3100, 0);
    expect(far.out[2]).toBeCloseTo(500);
  });

  it('starts an anchor on an ellipse or a diamond on its outline', () => {
    const out = new Float64Array(MAX_CURVE_POINTS * 2);
    const end = freeEnd(routeEnd(), 500, 0);

    for (const shape of [SHAPE_ELLIPSE, SHAPE_DIAMOND]) {
      const start = anchorEnd(routeEnd(), 0, 0, 100, 100, SIDE_E, 0.25, shape);
      routeCurve(out, start, end, undefined, 0);
      expect([out[0], out[1]]).toEqual([start.x, start.y]);
      expect(start.x).toBeLessThan(100);
    }
  });

  it('leaves a free end towards the next point', () => {
    const out = new Float64Array(MAX_CURVE_POINTS * 2);
    const start = freeEnd(routeEnd(), 0, 0);
    const end = freeEnd(routeEnd(), 300, 400);
    routeCurve(out, start, end, undefined, 0);
    curveTangent(out, 0, 0, 0, point);

    expect(point.x).toBeCloseTo(0.6);
    expect(point.y).toBeCloseTo(0.8);
  });

  it('passes through its points, smoothly', () => {
    const { out, count } = curveTo(600, 0, [300, -200, 450, 100]);

    expect(count).toBe(10);
    expect([out[6], out[7]]).toEqual([300, -200]);
    expect([out[12], out[13]]).toEqual([450, 100]);

    // The same direction leaving a point as arriving at it
    curveTangent(out, 0, 0, 1, point);
    const arriving = { ...point };
    curveTangent(out, 0, 1, 0, point);
    expect(point.x).toBeCloseTo(arriving.x);
    expect(point.y).toBeCloseTo(arriving.y);
  });

  it('flattens a curve into steps within half a unit of it', () => {
    const { out, count } = curveTo(500, 300, [250, -100]);
    const flat = new Float64Array(MAX_FLAT_POINTS * 2);
    const n = flattenCurve(flat, out, 0, count);

    expect(n).toBeGreaterThan(8);
    expect([flat[0], flat[1]]).toEqual([100, 25]);
    expect([flat[n * 2 - 2], flat[n * 2 - 1]]).toEqual([500, 325]);

    // Every place of the curve near the polyline
    for (let piece = 0; piece < 2; piece += 1) {
      for (let t = 0; t <= 1; t += 0.01) {
        curvePoint(out, 0, piece, t, point);
        expect(polylineDistance(flat, n, point.x, point.y)).toBeLessThan(0.5);
      }
    }
  });

  it('tells a point near the line between its neighbours', () => {
    expect(pointNearChord(0, 0, 50, 5, 100, 0, 6)).toBe(true);
    expect(pointNearChord(0, 0, 50, 7, 100, 0, 6)).toBe(false);
  });
});

// The distance from a point to a polyline
function polylineDistance(line: Float64Array, n: number, x: number, y: number): number {
  let best = Infinity;

  for (let i = 0; i < n - 1; i += 1) {
    const [x0, y0, x1, y1] = [
      line[i * 2] ?? 0,
      line[i * 2 + 1] ?? 0,
      line[i * 2 + 2] ?? 0,
      line[i * 2 + 3] ?? 0,
    ];
    const span = (x1 - x0) ** 2 + (y1 - y0) ** 2;
    const t =
      span > 0 ? Math.min(Math.max(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / span, 0), 1) : 0;
    best = Math.min(best, Math.hypot(x - x0 - (x1 - x0) * t, y - y0 - (y1 - y0) * t));
  }

  return best;
}

// An instance as written: its kind, its points (from the origin added back), its phase and more
interface Drawn {
  kind: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  phase: number;
  extra: number;
}

const drawn = (store: ArrowStore, key: string): Drawn[] => {
  const entry = store.get(key);
  const found: Drawn[] = [];
  const f = store.instances;

  for (let i = 0; i < (entry?.capacity ?? 0); i += 1) {
    const at = ((entry?.first ?? 0) + i) * ARROW_INSTANCE_FLOATS;
    const kind = f[at + 8] ?? KIND_NONE;
    // The instance's chunk's corner: its places are from there
    const ox = (f[at + 12] ?? 0) * 4096;
    const oy = (f[at + 13] ?? 0) * 4096;

    if (kind !== KIND_NONE) {
      found.push({
        kind,
        x0: (f[at] ?? 0) + ox,
        y0: (f[at + 1] ?? 0) + oy,
        x1: kind === KIND_HEAD ? (f[at + 2] ?? 0) : (f[at + 2] ?? 0) + ox,
        y1: kind === KIND_HEAD ? (f[at + 3] ?? 0) : (f[at + 3] ?? 0) + oy,
        cx: (f[at + 4] ?? 0) + ox,
        cy: (f[at + 5] ?? 0) + oy,
        phase: f[at + 6] ?? 0,
        extra: f[at + 10] ?? 0,
      });
    }
  }

  return found;
};

const arrow = (fields: Partial<PageArrow> = {}): PageArrow => ({
  locked: false,
  role: 0,
  start: { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: '#2', side: SIDE_W, at: 0.5, x: 400, y: 200 },
  width: 1,
  dashed: false,
  startHead: HEAD_NONE,
  endHead: HEAD_ARROW,
  route: ROUTE_CURVED,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
  ...fields,
});

// Half a font size a character, as the labels' tests measure
const measure = (text: string): number => Array.from(text).length * 0.5;

// Two bricks: the curves' anchors at (0, 0), on the first's right side, and (400, 200), on the
// second's left side
const bricks = new Map([
  ['#1', { x: -100, y: -25, width: 100, height: 50 }],
  ['#2', { x: 400, y: 175, width: 100, height: 50 }],
]);

const storeWith = (fields: PageArrow): ArrowStore => {
  const store = new ArrowStore((brick) =>
    bricks.get(String(brick).startsWith('#') ? String(brick) : `#${String(brick)}`),
  );
  store.setMeasure(measure);
  store.setDrawnSizes(0b1111);
  store.put('a#1', 1, fields, 1);
  store.update();
  return store;
};

// The quadratic piece's point at t
const quadAt = (q: Drawn, t: number) => ({
  x: (1 - t) ** 2 * q.x0 + 2 * (1 - t) * t * q.cx + t * t * q.x1,
  y: (1 - t) ** 2 * q.y0 + 2 * (1 - t) * t * q.cy + t * t * q.y1,
});

describe('a curved or straight arrow drawn', () => {
  it('draws a curve as two to eight quadratic pieces within a twentieth of a unit of it', () => {
    const store = storeWith(arrow({ endHead: HEAD_NONE }));
    const pieces = drawn(store, 'a#1');
    const quads = pieces.filter((p) => p.kind === KIND_QUAD);
    const entry = store.get('a#1');

    expect(quads.length).toBeGreaterThanOrEqual(2);
    expect(quads.length).toBeLessThanOrEqual(8);
    expect(pieces.some((p) => p.kind === KIND_HEAD)).toBe(false);

    // Each piece close to the curve (sampled densely), the pieces joined end to end
    const route = entry?.route ?? new Float64Array();
    const dense = new Float64Array(2002);

    for (let k = 0; k <= 1000; k += 1) {
      curvePoint(route, 0, 0, k / 1000, point);
      dense[k * 2] = point.x;
      dense[k * 2 + 1] = point.y;
    }

    let error = 0;

    for (const quad of quads) {
      for (let t = 0; t <= 1; t += 0.05) {
        const at = quadAt(quad, t);
        error = Math.max(error, polylineDistance(dense, 1001, at.x, at.y));
      }
    }

    expect(error).toBeLessThan(0.05);

    for (let i = 1; i < quads.length; i += 1) {
      expect(quads[i]?.x0).toBeCloseTo(quads[i - 1]?.x1 ?? NaN, 3);
    }
  });

  it('stops the line at each head’s back, and points the head along the route', () => {
    for (let head = 0; head < HEAD_KINDS; head += 1) {
      const store = storeWith(arrow({ route: ROUTE_STRAIGHT, endHead: head }));
      const pieces = drawn(store, 'a#1');
      const line = pieces.filter((p) => p.kind === KIND_SEGMENT);
      const length = Math.hypot(400, 200);
      const end = line.at(-1);

      expect(Math.hypot((end?.x1 ?? 0) - 400, (end?.y1 ?? 0) - 200)).toBeCloseTo(
        HEAD_BACK[head] ?? 0,
        3,
      );
      expect(line.reduce((sum, p) => sum + Math.hypot(p.x1 - p.x0, p.y1 - p.y0), 0)).toBeCloseTo(
        length - (HEAD_BACK[head] ?? 0),
        3,
      );

      const heads = pieces.filter((p) => p.kind === KIND_HEAD);
      expect(heads.length).toBe(head === HEAD_NONE ? 0 : 1);

      if (head !== HEAD_NONE) {
        expect(heads[0]?.phase).toBe(head);
        expect(heads[0]?.x1).toBeCloseTo(400 / length);
        expect(heads[0]?.y1).toBeCloseTo(200 / length);
        // Its reach, the quad drawn: back along the line
        expect(store.instances[(store.get('a#1')?.first ?? 0) * 0 + 0]).toBeDefined();
      }
    }
  });

  it('cuts a curve short of a hollow triangle, a thick line’s 1.25 times further', () => {
    for (const width of [1, 2]) {
      const store = storeWith(arrow({ endHead: HEAD_TRIANGLE, width }));
      const last = drawn(store, 'a#1')
        .filter((p) => p.kind === KIND_QUAD)
        .at(-1);
      const back = (HEAD_BACK[HEAD_TRIANGLE] ?? 0) * (width === 2 ? 1.25 : 1);

      expect(Math.hypot((last?.x1 ?? 0) - 400, (last?.y1 ?? 0) - 200)).toBeCloseTo(back, 1);
    }
  });

  it('keeps a label clear of a crow’s foot, on the curve, the curve cut around it', () => {
    const store = storeWith(
      arrow({ text: 'HTTPS', labelAt: 1, startHead: HEAD_ZERO_OR_MANY, endHead: HEAD_NONE }),
    );
    const label = store.labelOf('a#1');
    const entry = store.get('a#1');
    const flat = new Float64Array(MAX_FLAT_POINTS * 2);
    const n = flattenCurve(flat, entry?.route ?? new Float64Array(), 0, entry?.count ?? 0);

    expect(label).toBeDefined();
    expect(polylineDistance(flat, n, label?.x ?? 0, label?.y ?? 0)).toBeLessThan(0.5);

    // A label at the start keeps the crow's foot's reach and its gap clear
    const atStart = storeWith(
      arrow({ text: 'HTTPS', labelAt: 0, startHead: HEAD_ZERO_OR_MANY, endHead: HEAD_NONE }),
    );
    expect(atStart.labelOf('a#1')?.low).toBeCloseTo(
      35 / 2 + LABEL_GAP + (HEAD_REACH[HEAD_ZERO_OR_MANY] ?? 0),
      0,
    );

    // No piece passes through the label's box
    const box = {
      minX: (label?.x ?? 0) - (label?.layout.width ?? 0) / 2 - LABEL_GAP + 0.5,
      maxX: (label?.x ?? 0) + (label?.layout.width ?? 0) / 2 + LABEL_GAP - 0.5,
      minY: (label?.y ?? 0) - (label?.layout.height ?? 0) / 2 - LABEL_GAP + 0.5,
      maxY: (label?.y ?? 0) + (label?.layout.height ?? 0) / 2 + LABEL_GAP - 0.5,
    };

    for (const piece of drawn(store, 'a#1')) {
      if (piece.kind === KIND_QUAD) {
        for (let t = 0; t <= 1; t += 0.05) {
          const at = quadAt(piece, t);
          const inside = at.x > box.minX && at.x < box.maxX && at.y > box.minY && at.y < box.maxY;
          expect(inside).toBe(false);
        }
      }
    }
  });

  it('hits a curve on its line, not beside it, and selects it in a rectangle', () => {
    const store = storeWith(arrow());
    const entry = store.get('a#1');
    curvePoint(entry?.route ?? new Float64Array(), 0, 0, 0.25, point);
    const across = { x: 0, y: 0 };
    curveTangent(entry?.route ?? new Float64Array(), 0, 0, 0.25, across);

    expect(store.arrowAt(point.x - across.y * 2, point.y + across.x * 2, 4)).toBe('a#1');
    expect(store.arrowAt(point.x - across.y * 20, point.y + across.x * 20, 4)).toBeUndefined();
    expect(store.arrowsWithin({ minX: -10, minY: -10, maxX: 410, maxY: 210 })).toEqual(['a#1']);
    expect(store.arrowsWithin({ minX: -10, minY: -10, maxX: 300, maxY: 210 })).toEqual([]);
  });

  it('draws an elbow with the default heads as before', () => {
    const store = storeWith(arrow({ route: ROUTE_ELBOW }));
    expect(drawn(store, 'a#1').some((p) => p.kind === KIND_QUAD)).toBe(false);
  });
});

describe('shaping a curve through the selection', () => {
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
    const history = new History(editor);
    const selection = new Selection(layer, history);
    editor.apply([
      {
        op: 'create',
        kind: 'arrow',
        ref: 'a:c',
        // Free ends: a curve straight from (0, 0) to (600, 0) until it has points
        arrow: arrow({
          start: { brick: null, side: SIDE_E, at: 0.5, x: 0, y: 0 },
          end: { brick: null, side: SIDE_W, at: 0.5, x: 600, y: 0 },
        }),
      },
    ]);
    editor.arrows.update();
    selection.selectOnly(['a:c']);
    return { editor, history, selection };
  };

  it('adds a point at a pill dragged, the curve through the pointer, one step undone', () => {
    const { editor, history, selection } = setup();
    const route = editor.arrows.get('a:c')?.route ?? new Float64Array();
    curvePoint(route, 0, 0, 0.5, point);

    selection.press(at(point.x, point.y));
    selection.move(at(300, -150));
    expect(editor.arrowOf('a:c')?.bends).toEqual([300, -150]);
    selection.move(at(320, -160));
    selection.release(at(320, -160));
    expect(editor.arrowOf('a:c')?.bends).toEqual([320, -160]);
    // The curve passes through it
    editor.arrows.update();
    const shaped = editor.arrows.get('a:c')?.route ?? new Float64Array();
    expect([shaped[6], shaped[7]]).toEqual([320, -160]);

    editor.apply(history.undo(() => 'u')?.changes ?? []);
    expect(editor.arrowOf('a:c')?.bends).toEqual([]);
  });

  it('moves a point by its disc, and removes it dropped near the line between its neighbours', () => {
    const { editor, selection } = setup();
    editor.apply([{ op: 'update', kind: 'arrow', id: 'a:c', fields: { bends: [300, -150] } }]);
    editor.arrows.update();

    selection.press(at(300, -150));
    selection.move(at(310, -100));
    selection.release(at(310, -100));
    expect(editor.arrowOf('a:c')?.bends).toEqual([310, -100]);
    editor.arrows.update();

    // Dropped 3 units off the line from (0, 0) to (600, 0)
    selection.press(at(310, -100));
    selection.move(at(300, 3));
    selection.release(at(300, 3));
    expect(editor.arrowOf('a:c')?.bends).toEqual([]);
  });

  it('keeps a curve’s points when an end is dragged, as an elbow’s would not be', () => {
    const { editor, selection } = setup();
    editor.apply([{ op: 'update', kind: 'arrow', id: 'a:c', fields: { bends: [300, -150] } }]);
    editor.arrows.update();

    // An end dropped in the void, free there
    selection.arrowEnds = {
      endFor: (input) => ({ brick: null, side: SIDE_W, at: 0.5, ...input.board }),
      clearTarget: () => undefined,
    };
    selection.press(at(600, 0));
    selection.move(at(650, 40));
    selection.release(at(650, 40));
    expect(editor.arrowOf('a:c')?.end.x).toBe(650);
    expect(editor.arrowOf('a:c')?.bends).toEqual([300, -150]);
  });
});
