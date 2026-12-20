// @vitest-environment jsdom
// The texts drawn by the browser (docs/specs/html-texts.md, criteria 1 to 4): the mode and its
// margin; a text box minus the bricks over it; the bricks meeting a rectangle; the layer's
// elements, one a text on the screen with the layout's lines, none for the text open, clipped
// where a later brick covers them, the layer's transform the view's.
import { fontOf, SHAPE_FRAME, SHAPE_STROKE, SHAPE_TEXT } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { CHUNK_SIZE, letteringOf, styleOf } from '@applied/contracts/chunk';
import { freeLookOf, NO_LOOK, packFreeLook } from '@applied/contracts/look';
import { formatStyle } from '@applied/contracts/style-more';
import { COLOR_OFFSET, INSTANCE_BYTES, FILL_OFFSET } from '../../src/board/gpu-layout.js';
import { bricksMeeting } from '../../src/board/hit-test.js';
import {
  HTML_TEXTS_OFF,
  htmlMode,
  HtmlTexts,
  MAX_HTML_TEXTS,
  visibleParts,
  type TextsFrame,
} from '../../src/board/html-texts.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { boardPaints } from '../../src/board/palette-glsl.js';
import type { Rect } from '../../src/board/rect.js';
import { layoutText, type Measure } from '../../src/board/text-layout.js';

// A brick of a chunk: [id, x, y, width, height, text, textSize]
type Row = [number, number, number, number, number, string, number?];

function chunk(cx: number, cy: number, orderBase: number, bricks: Row[]): BakedChunk {
  const instances = new ArrayBuffer(bricks.length * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  const bytes = new Uint8Array(instances);
  const encoder = new TextEncoder();
  const encoded = bricks.map(([, , , , , text]) => encoder.encode(text));
  const offsets = new Uint32Array(bricks.length + 1);

  bricks.forEach(([, x, y, w, h, , textSize = 1], i) => {
    floats.set([x, y, w, h], (i * INSTANCE_BYTES) / 4);
    bytes[i * INSTANCE_BYTES + FILL_OFFSET + 2] = letteringOf(textSize, 0, 0);
    bytes[i * INSTANCE_BYTES + FILL_OFFSET + 3] = styleOf(1, 0, 0);
    offsets[i + 1] = (offsets[i] ?? 0) + (encoded[i]?.length ?? 0);
  });

  const text = new Uint8Array(offsets[bricks.length] ?? 0);
  encoded.forEach((part, i) => {
    text.set(part, offsets[i] ?? 0);
  });

  return {
    key: `${String(cx)},${String(cy)}`,
    cx,
    cy,
    instances,
    ids: Uint32Array.from(bricks.map(([id]) => id)),
    texts: { offsets, bytes: text },
    order: Uint32Array.from(Uint32Array.from(bricks.map(([id]) => id)), (_, i) => orderBase + i),
    byId: Uint32Array.from(Uint32Array.from(bricks.map(([id]) => id)), (_, i) => i),
  };
}

const fields = (x: number, y: number, text = '', width = 200, height = 100): BrickFields => ({
  locked: false,
  image: '',
  x,
  y,
  width,
  height,
  fill: 0,
  border: 1,
  dashed: false,
  text,
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 10_000,
  groups: [],
  angle: 0,
});

// Every character half a font size wide
const measure: Measure = (text) => Array.from(text).length * 0.5;

const area = (rects: readonly Rect[]): number =>
  rects.reduce((sum, r) => sum + (r.maxX - r.minX) * (r.maxY - r.minY), 0);

const disjoint = (rects: readonly Rect[]): boolean =>
  rects.every((a, i) =>
    rects.every(
      (b, j) =>
        i === j || a.minX >= b.maxX || b.minX >= a.maxX || a.minY >= b.maxY || b.minY >= a.maxY,
    ),
  );

describe('htmlMode', () => {
  it('starts from 8 px and up to 800 texts, ends below 7 px or above 1 000, keeps between', () => {
    // Size S, 12 units: 8 px at a scale of 2/3
    expect(htmlMode(0.67, 0, 'gpu')).toBe('html');
    expect(htmlMode(0.66, 0, 'gpu')).toBe('gpu');
    expect(htmlMode(1, MAX_HTML_TEXTS, 'gpu')).toBe('html');
    expect(htmlMode(1, MAX_HTML_TEXTS + 1, 'gpu')).toBe('gpu');

    // Kept between the two thresholds
    expect(htmlMode(0.6, 0, 'html')).toBe('html');
    expect(htmlMode(1, 900, 'html')).toBe('html');
    expect(htmlMode(1, HTML_TEXTS_OFF, 'html')).toBe('html');
    expect(htmlMode(0.58, 0, 'html')).toBe('gpu');
    expect(htmlMode(1, HTML_TEXTS_OFF + 1, 'html')).toBe('gpu');
  });
});

describe('visibleParts', () => {
  const box = { minX: 0, minY: 0, maxX: 100, maxY: 50 };

  it('keeps a box not covered, or only touched', () => {
    expect(visibleParts(box, [])).toEqual([box]);
    expect(visibleParts(box, [{ minX: 100, minY: 0, maxX: 200, maxY: 50 }])).toEqual([box]);
  });

  it('cuts a side, a corner, the middle, two overlapping covers, the whole', () => {
    const side = visibleParts(box, [{ minX: 60, minY: -10, maxX: 150, maxY: 60 }]);
    expect(side).toEqual([{ minX: 0, minY: 0, maxX: 60, maxY: 50 }]);

    const corner = visibleParts(box, [{ minX: 50, minY: 25, maxX: 150, maxY: 80 }]);
    expect(area(corner)).toBe(5_000 - 50 * 25);
    expect(disjoint(corner)).toBe(true);

    const middle = visibleParts(box, [{ minX: 40, minY: 10, maxX: 60, maxY: 40 }]);
    expect(middle).toHaveLength(4);
    expect(area(middle)).toBe(5_000 - 20 * 30);
    expect(disjoint(middle)).toBe(true);

    const two = visibleParts(box, [
      { minX: 20, minY: 10, maxX: 60, maxY: 40 },
      { minX: 40, minY: 20, maxX: 80, maxY: 60 },
    ]);
    // 5 000 less 40 × 30 and 40 × 30 (the part below the box left out), overlapping 20 × 20
    expect(area(two)).toBe(5_000 - 1_200 - 40 * 30 + 20 * 20);
    expect(disjoint(two)).toBe(true);

    expect(visibleParts(box, [{ minX: -1, minY: -1, maxX: 101, maxY: 51 }])).toEqual([]);
  });
});

describe('bricksMeeting', () => {
  it('finds the bricks meeting a rectangle, overhanging ones and live ones, no hidden copy', () => {
    const layer = new LiveLayer();
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 100, 100, 100, 100, 'a'],
        [2, 1_000, 1_000, 100, 100, 'b'],
        // Overhangs into chunk (1, 0)
        [3, CHUNK_SIZE - 50, 100, 100, 100, 'c'],
        [4, 150, 150, 100, 100, 'd'],
      ]),
    );
    layer.addChunk(chunk(1, 0, 4, [[5, 10, 10, 50, 50, 'e']]));
    // Brick 4 moved away: its baked copy hidden, its live one far off
    layer.put(keyOf(4), 4, fields(5_000, 5_000), 0);
    layer.put('n-1', undefined, fields(CHUNK_SIZE + 20, 120), 0);

    const met = bricksMeeting(layer, {
      minX: CHUNK_SIZE - 10,
      minY: 0,
      maxX: CHUNK_SIZE + 500,
      maxY: 500,
    });
    expect(met.map((brick) => brick.key).sort()).toEqual([keyOf(3), keyOf(5), 'n-1'].sort());
    expect(met.find((brick) => brick.key === keyOf(5))).toMatchObject({ rank: 4, index: 0 });

    const left = bricksMeeting(layer, { minX: 0, minY: 0, maxX: 300, maxY: 300 });
    expect(left.map((brick) => brick.key)).toEqual([keyOf(1)]);
  });
});

describe('HtmlTexts', () => {
  // The view: centred on (400, 300) at scale 1, 800 × 600, so the board from (0, 0) to (800, 600)
  function setUp(bricks: Row[]) {
    const host = document.createElement('div');
    const canvas = document.createElement('canvas');
    host.appendChild(canvas);
    const layer = new LiveLayer();
    layer.addChunk(chunk(0, 0, 0, bricks));
    const texts = new HtmlTexts(host, canvas.nextSibling);
    const frame: TextsFrame = {
      view: { centerX: 400, centerY: 300, scale: 1 },
      viewport: { width: 800, height: 600 },
      source: layer,
      edited: undefined,
      font: { measure, faces: { loaded: 1, missing: 0 } },
      version: '0',
    };
    const element = (key: string): HTMLDivElement | null =>
      texts.layer.querySelector(`[data-key="${key}"]`);
    return { host, layer, texts, frame, element };
  }

  it('shows each text on the screen with the layout’s lines, under the field', () => {
    const { host, texts, frame, element } = setUp([
      [1, 100, 100, 200, 100, 'Un texte assez long pour deux lignes', 2],
      [2, 400, 100, 200, 100, 'Deux'],
      [3, 3_000, 100, 200, 100, 'Loin'],
      [4, 100, 400, 200, 100, ''],
    ]);

    expect(texts.update(frame)).toBe('html');
    expect(texts.count).toBe(2);
    expect(host.children[1]).toBe(texts.layer);

    const one = element(keyOf(1));
    const lines = layoutText('Un texte assez long pour deux lignes', 2, 200, 100, measure).lines;
    expect(lines.length).toBeGreaterThan(1);
    expect([...(one?.children ?? [])].map((row) => row.textContent)).toEqual(lines);
    expect(one?.style.transform).toBe('translate(100px, 100px)');
    expect(one?.style.fontSize).toBe('18px');
    expect(one?.style.clipPath).toBe('');
    expect(element(keyOf(3))).toBeNull();
    expect(texts.layer.style.transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  });

  it('keeps an empty line as a non-breaking space alone, the height of a line', () => {
    const { texts, frame, element } = setUp([[1, 100, 100, 200, 200, 'Haut\n\nBas', 2]]);

    texts.update(frame);

    expect([...(element(keyOf(1))?.children ?? [])].map((row) => row.textContent)).toEqual([
      'Haut',
      ' ',
      'Bas',
    ]);
  });

  it('leaves out the text open, and clips a text a later brick covers', () => {
    const { texts, frame, element } = setUp([
      [1, 100, 100, 200, 100, 'Dessous'],
      [2, 200, 100, 200, 100, 'Dessus'],
      [3, 500, 300, 100, 100, 'Ouvert'],
    ]);

    texts.update({ ...frame, edited: keyOf(3) });
    expect(element(keyOf(3))).toBeNull();
    expect(element(keyOf(1))?.style.clipPath).toContain('M 0 0 H 100 V 100 H 0 Z');
    expect(element(keyOf(2))?.style.clipPath).toBe('');

    // Closed: shown
    texts.update(frame);
    expect(element(keyOf(3))).not.toBeNull();
  });

  // The ring drawn over a phone's screen, an agent's see-through box, a label, a pencil's circle:
  // the text under them is seen, as the GPU draws it
  it('is hidden by no brick over it that shows nothing there, live or baked', () => {
    const { layer, texts, frame, element } = setUp([[1, 100, 100, 200, 100, 'Dessous']]);
    const look = packFreeLook({ ...freeLookOf(NO_LOOK), opacity: 0 });
    const unfilled = { ...fields(90, 90, '', 400, 400), look };
    const cut = (): boolean => {
      const text = element(keyOf(1));
      // Wholly covered, it has no element
      return text?.style.clipPath !== '' || text.style.maskImage !== '';
    };
    const under = (fields: BrickFields, version: string): boolean => {
      layer.put('n-1', undefined, fields, 0);
      texts.update({ ...frame, version });
      return cut();
    };
    const shown = { kind: 'colour', color: 3, opacity: 40 } as const;
    boardPaints.add(200, 0xffffff00);

    expect(under({ ...unfilled, look: NO_LOOK }, '1')).toBe(true);
    expect(under(unfilled, '2')).toBe(false);
    expect(under({ ...unfilled, look: NO_LOOK, fill: 200 }, '3')).toBe(false);
    expect(under({ ...unfilled, look: NO_LOOK, shape: SHAPE_TEXT, text: 'Dessus' }, '4')).toBe(
      false,
    );
    expect(under({ ...unfilled, look: NO_LOOK, shape: SHAPE_STROKE }, '5')).toBe(false);
    // A picture over that see-through colour hides what is under it
    expect(under({ ...unfilled, look: NO_LOOK, fill: 200, image: 'a1' }, '8')).toBe(true);
    // Another of its fills shows: it hides again, unless that one is switched off
    expect(under({ ...unfilled, styleMore: formatStyle({ fills: [shown] }) }, '6')).toBe(true);
    expect(
      under({ ...unfilled, styleMore: formatStyle({ fills: [{ ...shown, hidden: true }] }) }, '7'),
    ).toBe(false);
  });

  it('follows the view, removes what leaves the screen, and goes back to the GPU', () => {
    const { texts, frame, element } = setUp([[1, 100, 100, 200, 100, 'Un']]);

    texts.update(frame);
    const shown = element(keyOf(1));

    // Panned 600 units right: the brick off the screen
    texts.update({ ...frame, view: { centerX: 1_000, centerY: 300, scale: 1 } });
    expect(element(keyOf(1))).toBeNull();

    // Back and zoomed in twice: the layer scaled, the element made again
    texts.update({ ...frame, view: { centerX: 400, centerY: 300, scale: 2 } });
    expect(texts.layer.style.transform).toBe('matrix(2, 0, 0, 2, -400, -300)');
    expect(element(keyOf(1))).not.toBe(shown);

    // Zoomed out below 7 px for size S: the GPU, no element, the layer hidden
    expect(texts.update({ ...frame, view: { centerX: 400, centerY: 300, scale: 0.5 } })).toBe(
      'gpu',
    );
    expect(texts.layer.children).toHaveLength(0);
    expect(texts.layer.hidden).toBe(true);
  });

  it('writes nothing again while nothing changed, and an element again when its text did', () => {
    const { layer, texts, frame, element } = setUp([[1, 100, 100, 200, 100, 'Avant']]);

    texts.update(frame);
    const shown = element(keyOf(1));
    const row = shown?.firstElementChild;
    texts.update(frame);
    expect(shown?.firstElementChild).toBe(row);

    layer.put(keyOf(1), 1, fields(100, 100, 'Après'), 0);
    texts.update({ ...frame, version: '1' });
    expect(element(keyOf(1))?.textContent).toBe('Après');
  });

  // docs/specs/variables-and-prefabs.md, item 37: a scroll edits no brick and moves no view
  it('follows a frame scrolled in Play, with no brick edited', () => {
    const { layer, texts, frame, element } = setUp([]);
    layer.put(
      keyOf(1),
      1,
      { ...fields(0, 0, '', 400, 600), shape: SHAPE_FRAME, clip: true, layoutMore: 'scroll:y' },
      0,
    );
    layer.put(keyOf(2), 2, { ...fields(0, 300, 'Row'), parent: 1 }, 0);
    texts.update(frame);
    expect(element(keyOf(2))?.style.transform).toBe('translate(0px, 300px)');

    layer.clips.scroll(keyOf(1), 0, 100);
    texts.update(frame);
    expect(element(keyOf(2))?.style.transform).toBe('translate(0px, 200px)');

    layer.clips.unscroll();
    texts.update(frame);
    expect(element(keyOf(2))?.style.transform).toBe('translate(0px, 300px)');
  });

  // docs/specs/typography.md
  it('writes a text in its font and line height, a baked brick’s from its chunk’s extras', () => {
    const { layer, texts, frame, element } = setUp([]);
    layer.addChunk({
      ...chunk(0, 0, 0, [
        [1, 100, 100, 200, 100, 'Inter'],
        [2, 400, 100, 200, 100, 'Serif'],
      ]),
      extras: {
        index: Uint32Array.of(1),
        font: Uint8Array.of(fontOf(1, 2)),
        lineHeight: Uint8Array.of(150),
        sizing: Uint8Array.of(0),
        fit: Uint8Array.of(0),
        shadow: Uint32Array.of(0),
      },
    });
    const styleOfKey = (id: number) => element(keyOf(id))?.style;

    texts.update(frame);
    expect(styleOfKey(1)?.fontFamily).toBe('');
    expect(styleOfKey(1)?.lineHeight).toBe('20px');
    expect(styleOfKey(2)?.fontFamily).toContain('Source Serif 4');
    expect(styleOfKey(2)?.fontWeight).toBe('600');
    expect(styleOfKey(2)?.lineHeight).toBe('21px');

    // The font alone changed: written again; a live brick's from its fields
    layer.put(keyOf(1), 1, { ...fields(100, 100, 'Inter'), font: fontOf(3, 1) }, 0);
    texts.update({ ...frame, version: '1' });
    expect(styleOfKey(1)?.fontFamily).toContain('Caveat');
    expect(styleOfKey(1)?.fontWeight).toBe('400');
  });

  // docs/specs/stroke-colour.md
  it('writes a text in its own colour, not its border’s, baked or live', () => {
    const { layer, texts, frame, element } = setUp([]);
    const baked = chunk(0, 0, 0, [
      [1, 100, 100, 200, 100, 'Suit'],
      [2, 400, 100, 200, 100, 'Bordure'],
    ]);
    const bytes = new Uint8Array(baked.instances);
    bytes[COLOR_OFFSET] = 6;
    bytes[INSTANCE_BYTES + COLOR_OFFSET] = 6;
    layer.addChunk({ ...baked, textColors: { index: Uint32Array.of(1), color: Uint8Array.of(2) } });
    const colour = (id: number) => element(keyOf(id))?.style.color;

    texts.update(frame);
    const red = colour(1);
    const blue = colour(2);
    expect(red).not.toBe(blue);

    layer.put(keyOf(1), 1, { ...fields(100, 100, 'Suit'), color: 2, strokeColor: 6 }, 0);
    texts.update({ ...frame, version: '1' });
    expect(colour(1)).toBe(blue);
  });

  it('waits for the font, and is removed with the board', () => {
    const { host, texts, frame } = setUp([[1, 100, 100, 200, 100, 'Un']]);

    expect(texts.update({ ...frame, font: undefined })).toBe('gpu');
    texts.destroy();
    expect(host.contains(texts.layer)).toBe(false);
  });

  it('shows the texts whose face is loaded, the others once theirs is', () => {
    const { layer, texts, frame, element } = setUp([[1, 100, 100, 200, 100, 'Inter']]);
    layer.put('c1', undefined, { ...fields(400, 100, 'Serif'), font: fontOf(1, 0) }, 0);
    const faces = { loaded: 1, missing: 0 };
    // As the board's font measures: 0 and the face noted while it is not loaded
    const font = {
      faces,
      measure: (text: string, face = 0): number => {
        if ((faces.loaded & (1 << face)) === 0) {
          faces.missing |= 1 << face;
          return 0;
        }

        return measure(text, face);
      },
    };

    texts.update({ ...frame, font });
    expect(element(keyOf(1))?.textContent).toBe('Inter');
    expect(element('c1')).toBeNull();
    expect(texts.count).toBe(1);

    faces.loaded |= 1 << fontOf(1, 0);
    texts.update({ ...frame, font });
    expect(element('c1')?.textContent).toBe('Serif');
    expect(element('c1')?.style.fontFamily).toContain('Source Serif 4');
    expect(texts.count).toBe(2);
  });
});
