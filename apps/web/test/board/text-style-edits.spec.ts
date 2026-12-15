// A page's text style applied (docs/specs/page-settings.md, item 5): one change a text setting its
// font (family and weight), size and line height, only those that differ; a preset's size as that
// preset; a frame, a picture, an icon and a stroke left as they are.
import {
  fontOf,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { newBrick } from '../../src/board/creation.js';
import { inspectorStateOf } from '../../src/board/inspector-state.js';
import { fitFreeText } from '../../src/board/text-layout.js';
import { textStyleEdits } from '../../src/board/text-style-edits.js';

const at = { x: 0, y: 0 };
const text = (fields: Partial<BrickFields> = {}, shape = SHAPE_RECTANGLE): BrickFields => ({
  ...newBrick(at, at, false, shape),
  text: 'Total',
  ...fields,
});
// Inter 600, 32, 120 %
const H1 = { name: 'H1', font: fontOf(0, 2), size: 32, lineHeight: 120 };

describe('textStyleEdits', () => {
  it('sets a text’s four values in one change, then nothing more', () => {
    const [change, ...others] = textStyleEdits([{ key: '#4', fields: text() }], H1, undefined);
    expect(others).toEqual([]);
    expect(change).toMatchObject({
      op: 'update',
      id: 4,
      fields: { font: fontOf(0, 2), lineHeight: 120 },
    });
    const fields = { ...text(), ...(change?.op === 'update' ? change.fields : {}) };
    expect(inspectorStateOf([fields])).toMatchObject({
      textPx: 32,
      fontFamily: 0,
      fontWeight: 2,
      lineHeight: 120,
    });
    expect(textStyleEdits([{ key: '#4', fields }], H1, undefined)).toEqual([]);
  });

  it('sizes a text’s box in the style’s own font and line height', () => {
    // A measure that tells the faces apart: the bolder, the wider
    const measure = (line: string, face = 0): number => Array.from(line).length * (0.5 + face / 64);
    const free = text({ text: 'Total due', handSized: false }, SHAPE_TEXT);
    const [change] = textStyleEdits([{ key: '#4', fields: free }], H1, measure);
    const fitted = fitFreeText('Total due', 32, free.width, false, measure, false, H1.font, 120);
    expect(change).toMatchObject({ fields: { width: fitted.width, height: fitted.height } });
  });

  it('leaves a locked text', () => {
    expect(textStyleEdits([{ key: '#4', fields: text({ locked: true }) }], H1, undefined)).toEqual(
      [],
    );
  });

  it('gives each text what it lacks, back to the defaults too', () => {
    const body = { name: 'Body', font: 0, size: TEXT_SIZES[1], lineHeight: 0 };
    expect(
      textStyleEdits(
        [
          { key: 'a', fields: text({ lineHeight: 150 }) },
          { key: 'b', fields: text({ font: 3 }, SHAPE_TEXT) },
          { key: 'c', fields: text() },
        ],
        body,
        undefined,
      ),
    ).toEqual([
      { op: 'update', id: 'a', fields: { lineHeight: 0 } },
      { op: 'update', id: 'b', fields: { font: 0 } },
    ]);
  });

  it('leaves what holds no text of a style', () => {
    for (const shape of [SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE]) {
      expect(textStyleEdits([{ key: '#1', fields: text({ shape }) }], H1, undefined)).toEqual([]);
    }
  });
});
