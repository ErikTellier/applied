// A rich text's lines laid out, written as glyphs and edited (docs/specs/rich-text.md, Validation:
// unit, web): the layout of mixed lines (heights, indents, dividers, titles centred, the cut); the
// glyph rows; the keys of item 4 on one line and on a selection of lines; Enter in a list; the
// markers dimmed; the Lines row's state and edits.
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  fontOf,
  SHAPE_FRAME,
  SHAPE_STROKE,
  SHAPE_TEXT,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { describe, expect, it } from 'vitest';
import { inspectorStateOf } from '../../src/board/inspector-state.js';
import { lineEdits, lineStyleOf } from '../../src/board/inspector-edits.js';
import {
  coveredStyles,
  enterInList,
  linesOf,
  markerSpans,
  toggleAll,
  toggleCovered,
} from '../../src/board/rich-edits.js';
import { FACE_ITALIC, faceFont, faceOf } from '../../src/board/text-faces.js';
import { GLYPH_FLOATS, writeGlyphs, type Glyph } from '../../src/board/text-glyphs.js';
import { styleKey } from '../../src/board/text-editor.js';
import {
  DIVIDER_THICKNESS,
  fitBox,
  layoutRows,
  layoutText,
  LINE_HEIGHT_RATIO,
  TEXT_PADDING,
  textHeight,
} from '../../src/board/text-layout.js';

// A monospaced font: every character half the font size wide, a bold one 0.6
const measure = (text: string, face = 0): number =>
  Array.from(text).length * ((face & 12) === 0 ? 0.5 : 0.6);

// Size M (14 units): a line 20 units high; its title at L (18 units)
const M = 1;
const LINE = 20;
const TITLE_SIZE = TEXT_SIZES[2];

// Inter 700 and JetBrains Mono 400, as faces
const BOLD = fontOf(0, 3);
const MONO = fontOf(2, 0);

describe('text faces', () => {
  it('packs the styles above the font and names the CSS font', () => {
    expect(faceOf(false, false, false)).toBe(0);
    expect(faceOf(true, true, true)).toBe(BOLD | FACE_ITALIC | MONO);
    expect(faceFont(0, 32)).toBe('400 32px Inter');
    expect(faceFont(BOLD | FACE_ITALIC | MONO, 14)).toBe('italic 700 14px "JetBrains Mono"');
  });
});

describe('layoutRows', () => {
  it('lays a title one size up, bold and centred, then the lines under it', () => {
    const rows = layoutRows('# Order\n**id**\n_note_', M, 300, Infinity, measure);

    expect(rows.map((row) => row.text)).toEqual(['Order', 'id', 'note']);
    expect(rows[0]).toMatchObject({ fontSize: TITLE_SIZE, centred: true, face: BOLD });
    expect(rows[0]?.height).toBeCloseTo(TITLE_SIZE * LINE_HEIGHT_RATIO);
    expect(rows[1]).toMatchObject({ fontSize: 14, centred: false, face: BOLD });
    expect(rows[2]).toMatchObject({ face: FACE_ITALIC });
    expect(rows[1]?.top).toBeCloseTo(TITLE_SIZE * LINE_HEIGHT_RATIO);
    expect(rows[2]?.top).toBeCloseTo(TITLE_SIZE * LINE_HEIGHT_RATIO + LINE);
  });

  it('makes a divider half a line tall, across the room', () => {
    const rows = layoutRows('a\n---\nb', M, 200, Infinity, measure);

    expect(rows[1]).toMatchObject({ divider: true, width: 200, text: '' });
    expect(rows[1]?.height).toBe(LINE / 2);
    expect(rows[2]?.top).toBe(LINE + LINE / 2);
  });

  it('hangs a bullet: its wrapped rows under its text, the mark on the first', () => {
    // "• " is 2 characters, 14 units; the room 84: 70 for the text, 10 characters a row
    const rows = layoutRows('- aaaa bbbb cccc', M, 84, Infinity, measure);

    expect(rows.map((row) => row.text)).toEqual(['aaaa bbbb', 'cccc']);
    expect(rows.map((row) => row.bullet)).toEqual([true, false]);
    expect(rows.map((row) => row.indent)).toEqual([14, 14]);
  });

  it('cuts the rows that do not fit, the last shown ending in "…"', () => {
    const rows = layoutRows('one\ntwo\nthree', M, 200, 2 * LINE, measure);

    expect(rows.map((row) => row.text)).toEqual(['one', 'two…']);
  });

  it('gives no row for a text with nothing to draw, a row for a divider alone', () => {
    expect(layoutRows('  \n', M, 200, Infinity, measure)).toEqual([]);
    expect(layoutRows('---', M, 200, Infinity, measure)).toHaveLength(1);
  });
});

describe('layoutText of a rich text', () => {
  it('carries the rows and their height, and keeps a plain text as it was', () => {
    const rich = layoutText('# A\n- b', M, 200, 200, measure, 0, ALIGN_LEFT, true);
    const plain = layoutText('# A\n- b', M, 200, 200, measure, 0, ALIGN_LEFT);

    expect(rich.lines).toEqual(['A', 'b']);
    expect(rich.blockHeight).toBeCloseTo(TITLE_SIZE * LINE_HEIGHT_RATIO + LINE);
    expect(plain.rows).toBeUndefined();
    expect(plain.lines).toEqual(['# A', '- b']);
  });

  it("lays a frame's rich title as its first line, in its face", () => {
    const layout = layoutText('**Plan**', M, 200, 100, measure, SHAPE_FRAME, ALIGN_CENTER, true);

    expect(layout.lines).toEqual(['Plan']);
    expect(layout.rows?.[0]?.face).toBe(BOLD);
    expect(layout.offsetY).toBeLessThan(0);
  });

  it('grows a brick to its rows: their widths and heights', () => {
    const text = '# Title\n---\nfield';
    const height = textHeight(text, M, 200, measure, 0, true);
    const expected = TITLE_SIZE * LINE_HEIGHT_RATIO + LINE / 2 + LINE + 2 * TEXT_PADDING;

    expect(height).toBe(Math.max(Math.ceil(expected), 64));
    // The title's 5 bold characters at 18 units, 54 units, the widest row
    expect(fitBox('# Title', M, 10, 10, measure, 0, true).width).toBe(
      Math.ceil(5 * 0.6 * TITLE_SIZE + 2 * TEXT_PADDING + 0.01),
    );
    expect(fitBox('# Title', M, 10, 10, measure, SHAPE_TEXT, true).width).toBeGreaterThan(0);
  });
});

describe('writeGlyphs of a rich text', () => {
  const glyph: Glyph = {
    advance: 0.5,
    x: 0,
    y: -1,
    width: 0.5,
    height: 1,
    u0: 0,
    v0: 0,
    u1: 1,
    v1: 1,
  };
  const font = {
    capHeight: 0.7,
    glyphOf: (character: string) => (character === ' ' ? { ...glyph, width: 0 } : glyph),
    solid: { u0: 0.1, v0: 0.1, u1: 0.2, v1: 0.2 },
  };

  it("writes a bullet's mark, its text past the indent, and a divider's rule", () => {
    const layout = layoutText('- ab\n---', M, 200, 200, measure, 0, ALIGN_LEFT, true);
    const out: number[] = [];
    const written = writeGlyphs(out, layout, 100, 100, 3, font);
    // The mark, "a", "b", and the rule
    expect(written).toBe(4);
    const xs = Array.from({ length: written }, (_, i) => out[i * GLYPH_FLOATS] ?? 0);
    const room = 200 - 2 * TEXT_PADDING;
    expect(xs[0]).toBeCloseTo(100 - room / 2);
    expect(xs[1]).toBeCloseTo(100 - room / 2 + 14);
    const rule = 3 * GLYPH_FLOATS;
    expect(out[rule]).toBeCloseTo(100 - room / 2);
    expect(out[rule + 2]).toBeCloseTo(room);
    expect(out[rule + 3]).toBe(DIVIDER_THICKNESS);
    expect(out[rule + 4]).toBeCloseTo(0.1);
  });
});

describe('the keys of item 4', () => {
  const key = (k: string, code: string, mods: Partial<KeyboardEvent> = {}) =>
    styleKey({
      key: k,
      code,
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      ...mods,
    });

  it('reads Ctrl+B, Ctrl+I, Ctrl+E, Ctrl+Alt+1 and Ctrl+Shift+8', () => {
    expect(key('b', 'KeyB')).toBe('bold');
    expect(key('I', 'KeyI')).toBe('italic');
    expect(key('e', 'KeyE')).toBe('mono');
    expect(key('&', 'Digit1', { altKey: true })).toBe('title');
    expect(key('*', 'Digit8', { shiftKey: true })).toBe('bullet');
    expect(key('b', 'KeyB', { ctrlKey: false })).toBeUndefined();
    expect(key('x', 'KeyX')).toBeUndefined();
    expect(key('b', 'KeyB', { shiftKey: true })).toBeUndefined();
  });

  it('toggles a style on the caret line, keeping the caret on its character', () => {
    // The caret after "Or" in "Order"
    const next = toggleCovered({ text: 'a\nOrder', start: 4, end: 4 }, 'bold');

    expect(next.text).toBe('a\n**Order**');
    expect(next.start).toBe(6);
    expect(toggleCovered(next, 'bold').text).toBe('a\nOrder');
  });

  it('sets a style on every line covered, unless they all have it', () => {
    const text = '- x\ny\nz';
    const both = toggleCovered({ text, start: 0, end: 5 }, 'bullet');

    expect(both.text).toBe('- x\n- y\nz');
    expect(toggleCovered({ text: both.text, start: 0, end: 7 }, 'bullet').text).toBe('x\ny\nz');
    expect(toggleCovered({ text: 'x', start: 0, end: 0 }, 'title').text).toBe('# x');
    expect(toggleCovered({ text: '---', start: 0, end: 0 }, 'bold').text).toBe('---');
  });

  it('continues a list on Enter, and ends it on an empty bullet', () => {
    expect(enterInList({ text: '- ab', start: 3, end: 3 })).toEqual({
      text: '- a\n- b',
      start: 6,
      end: 6,
    });
    expect(enterInList({ text: 'x\n- ', start: 4, end: 4 })).toEqual({
      text: 'x\n',
      start: 2,
      end: 2,
    });
    expect(enterInList({ text: 'plain', start: 2, end: 2 })).toBeUndefined();
    expect(enterInList({ text: '- ab', start: 2, end: 3 })).toBeUndefined();
  });

  it('finds the markers to dim', () => {
    expect(markerSpans('# **x**')).toEqual([
      [0, 2],
      [2, 4],
      [5, 7],
    ]);
    expect(markerSpans('---')).toEqual([[0, 3]]);
    expect(markerSpans('plain')).toEqual([]);
  });
});

describe('the Lines row', () => {
  const brick = (fields: Partial<BrickFields>): BrickFields =>
    ({
      x: 0,
      y: 0,
      width: 200,
      height: 64,
      text: 'a\nb',
      textSize: 1,
      shape: 0,
      handSized: false,
      fill: 0,
      ...fields,
    }) as BrickFields;

  it('shows a style pressed when every line has it, none for a stroke', () => {
    const state = inspectorStateOf([brick({ text: '# a\n# b', rich: true })]);
    expect(state?.lineStyles).toMatchObject({ title: true, bold: false });
    expect(inspectorStateOf([brick({ text: '# a' })])?.lineStyles?.title).toBe(false);
    expect(
      inspectorStateOf([brick({ shape: SHAPE_FRAME }), brick({ shape: SHAPE_STROKE, points: '' })])
        ?.lineStyles,
    ).toBeUndefined();
    expect(coveredStyles({ text: '# a\nb', start: 0, end: 0 }).title).toBe(true);
  });

  it('sets a style on every line of the bricks, making them rich', () => {
    const changes = lineEdits([{ key: 'b:1', fields: brick({}) }], 'bold', measure);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.op === 'update' && changes[0].fields).toMatchObject({
      text: '**a**\n**b**',
      rich: true,
    });
    expect(toggleAll('**a**\n**b**', 'bold')).toBe('a\nb');
    expect(lineStyleOf('lineMono')).toBe('mono');
    expect(lineStyleOf('fill')).toBeUndefined();
    expect(linesOf({ text: '# a' })[0]?.text).toBe('# a');
  });
});
