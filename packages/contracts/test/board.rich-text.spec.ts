// A rich text's lines (docs/specs/rich-text.md): each kind and face read from its markers, in their
// nesting order only, an unwrapped marker kept as text, every text written back as it was read, and
// the shapes whose text may be rich.
import {
  SHAPE_DIAMOND,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '../src/board.brick.js';
import {
  hasRichText,
  isRichMarker,
  splitRuns,
  withoutRuns,
  writeRun,
  LINE_BULLET,
  LINE_DIVIDER,
  LINE_PLAIN,
  LINE_TITLE,
  parseLines,
  type RichLine,
  richPlain,
  writeLines,
} from '../src/board.rich-text.js';

const NL = String.fromCharCode(10);
const line = (kind: number, text: string, faces: Partial<RichLine> = {}): RichLine => ({
  kind,
  bold: false,
  underline: false,
  strike: false,
  italic: false,
  mono: false,
  text,
  ...faces,
});

describe('parseLines', () => {
  it('reads a title, a divider, a bullet and plain lines, one entry a line', () => {
    expect(parseLines(['# Order', '---', '- item', 'plain'].join(NL))).toEqual([
      line(LINE_TITLE, 'Order'),
      line(LINE_DIVIDER, ''),
      line(LINE_BULLET, 'item'),
      line(LINE_PLAIN, 'plain'),
    ]);
    expect(parseLines('')).toEqual([line(LINE_PLAIN, '')]);
    expect(parseLines(NL)).toEqual([line(LINE_PLAIN, ''), line(LINE_PLAIN, '')]);
  });

  it('reads bold, italic and mono wrapped whole, nested in that order only', () => {
    expect(parseLines('**x**')).toEqual([line(LINE_PLAIN, 'x', { bold: true })]);
    expect(parseLines('_x_')).toEqual([line(LINE_PLAIN, 'x', { italic: true })]);
    expect(parseLines('`x`')).toEqual([line(LINE_PLAIN, 'x', { mono: true })]);
    expect(parseLines('# **_`Order`_**')).toEqual([
      line(LINE_TITLE, 'Order', { bold: true, italic: true, mono: true }),
    ]);
    expect(parseLines('**__~~_`x`_~~__**')).toEqual([
      line(LINE_PLAIN, 'x', {
        bold: true,
        underline: true,
        strike: true,
        italic: true,
        mono: true,
      }),
    ]);
    expect(parseLines('___x___')).toEqual([
      line(LINE_PLAIN, 'x', { underline: true, italic: true }),
    ]);
    // Out of order, the inner markers are text
    expect(parseLines('_**x**_')).toEqual([line(LINE_PLAIN, '**x**', { italic: true })]);
    expect(parseLines('`**x**`')).toEqual([line(LINE_PLAIN, '**x**', { mono: true })]);
  });

  it('keeps as text a marker that wraps nothing, wraps a part, or is not followed by a space', () => {
    for (const text of ['a * b', '****', '**', '***', '__', '_', '``', '**x', 'a **b** c']) {
      expect(parseLines(text), text).toEqual([line(LINE_PLAIN, text)]);
    }

    for (const text of ['--- ', ' ---', '----', '-x', '#x', '#', '-']) {
      expect(parseLines(text), text).toEqual([line(LINE_PLAIN, text)]);
    }
  });
});

describe('writeLines', () => {
  it('writes back every text as it read it', () => {
    for (const text of [
      '',
      ['# Order', '---', '`id: UUID`', '_cancel()_'].join(NL),
      '# ',
      '- ',
      '# **Order**',
      'trailing  ',
      '**_**',
      '__a__',
      '~~a~~',
      '_____',
      `${NL}${NL}`,
    ]) {
      expect(writeLines(parseLines(text))).toBe(text);
    }
  });

  it('writes the markers in their order, a divider alone and no wrapper around nothing', () => {
    expect(writeLines([line(LINE_BULLET, 'x', { bold: true, italic: true, mono: true })])).toBe(
      '- **_`x`_**',
    );
    expect(writeLines([line(LINE_DIVIDER, 'x', { bold: true })])).toBe('---');
    expect(writeLines([line(LINE_PLAIN, '', { bold: true, mono: true })])).toBe('');
    expect(writeLines([line(LINE_TITLE, ''), line(LINE_PLAIN, 'a')])).toBe(`# ${NL}a`);
  });
});

describe('isRichMarker and richPlain', () => {
  it('says which typed lines make a brick rich', () => {
    expect(isRichMarker('# Order')).toBe(true);
    expect(isRichMarker('- item')).toBe(true);
    expect(isRichMarker('---')).toBe(true);
    expect(isRichMarker('--- ')).toBe(false);
    expect(isRichMarker('-x')).toBe(false);
    expect(isRichMarker('**bold**')).toBe(false);
  });

  it('takes the markers away, a divider an empty line', () => {
    expect(richPlain(['# **Order**', '---', '- `id`', 'a * b'].join(NL))).toBe(
      ['Order', '', 'id', 'a * b'].join(NL),
    );
  });
});

describe('splitRuns', () => {
  it('gives the words and the formulas of a line, and writes each formula back', () => {
    const run = { id: 4096 * 4096 * 3 + 4096 * 2 + 1, set: 'x', text: 'a = b' };
    const text = `so ${writeRun(run)}, then ${writeRun({ ...run, id: 0 })}`;
    expect(splitRuns(text)).toEqual(['so ', run, ', then ', { ...run, id: 0 }]);
    expect(withoutRuns(text)).toBe('so a = b, then a = b');
    expect(splitRuns('')).toEqual([]);
    expect(splitRuns('a = b')).toEqual(['a = b']);
  });

  it('leaves as words a formula that is not whole', () => {
    const cut = writeRun({ id: 1, set: 'x', text: 'a' }).slice(0, -1);
    expect(splitRuns(cut)).toEqual([cut]);
  });
});

describe('hasRichText', () => {
  it('lets a box, a free text and a frame be rich, not a stroke, an image or an icon', () => {
    for (const shape of [SHAPE_RECTANGLE, SHAPE_DIAMOND, SHAPE_TEXT, SHAPE_FRAME]) {
      expect(hasRichText(shape)).toBe(true);
    }

    for (const shape of [SHAPE_STROKE, SHAPE_IMAGE, SHAPE_ICON]) {
      expect(hasRichText(shape)).toBe(false);
    }
  });
});
