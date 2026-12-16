// The page and the server lay a text's looks out alike (docs/specs/inspector-looks.md, items 13 to 17):
// the lines, how far off the centre they lie, the height and the width of a box that hugs them, over
// the shared fixture (packages/contracts/fixtures/text-looks.json), which lettering.rs is checked
// against too. Its texts are in JetBrains Mono, every character of which is 0.6 of the size wide, so
// that no font is needed here. UPDATE_FIXTURES=1 writes what the page gives now.
import { readFileSync, writeFileSync } from 'node:fs';
import { fontOf, SHAPE_TEXT } from '@applied/contracts/brick';
import { parseStyle } from '@applied/contracts/style-more';
import { fitBox, fitFreeText, layoutText, textHeight } from '../../src/board/text-layout.js';

interface Case {
  text: string;
  size: number;
  shape: number;
  width: number;
  height: number;
  rich: boolean;
  style: string;
  lines: string[];
  offset: number;
  tall: number;
  hug: number;
}

const FIXTURE = new URL('../../../../packages/contracts/fixtures/text-looks.json', import.meta.url);
const MONO = fontOf(2, 0);
const measure = (text: string): number => Array.from(text).length * 0.6;
const cases = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Case[];

// What the page makes of a case's text
function laidOut(one: Case): Pick<Case, 'lines' | 'offset' | 'tall' | 'hug'> {
  const { text, size, shape, width, height, rich } = one;
  const style = parseStyle(one.style);
  const layout = layoutText(text, size, width, height, measure, shape, 0, rich, 0, MONO, 0, style);
  const hug =
    shape === SHAPE_TEXT
      ? fitFreeText(text, size, width, false, measure, rich, MONO, 0, style)
      : fitBox(text, size, 0, 0, measure, shape, rich, 0, MONO, 0, style);

  return {
    lines: layout.lines,
    offset: Math.round(layout.offsetY * 1000) / 1000,
    tall: textHeight(text, size, width, measure, shape, rich, 0, MONO, 0, style),
    hug: hug.width,
  };
}

describe('the looks of a text, on the fixture the server is checked against', () => {
  if (process.env['UPDATE_FIXTURES'] === '1') {
    const fresh = cases.map((one) => ({ ...one, ...laidOut(one) }));
    writeFileSync(FIXTURE, `${JSON.stringify(fresh, null, 2)}\n`);
  }

  it.each(cases.map((one) => [`${one.style || 'none'} on "${one.text.slice(0, 12)}"`, one]))(
    '%s',
    (_, one) => {
      const { lines, offset, tall, hug } = one;
      expect(laidOut(one)).toEqual({ lines, offset, tall, hug });
    },
  );
});
