// The texts' faces (docs/specs/typography.md): the same table as the server's, both checked against the
// shared fixture (packages/contracts/fixtures/faces.json); a line's styles over its brick's font.
import { readFileSync } from 'node:fs';
import { fontOf } from '@applied/contracts/brick';
import {
  DRAWN_FACES,
  drawnFace,
  FACE_COUNT,
  FACE_ITALIC,
  faceFamily,
  faceFont,
  faceOf,
  faceWeight,
  thinningOf,
} from '../../src/board/text-faces.js';

interface FaceRow {
  face: number;
  drawn: number;
  family: string;
  weight: number;
  italic: boolean;
}

const fixture = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/faces.json', import.meta.url),
    'utf8',
  ),
) as { faces: FaceRow[] };

describe('the faces', () => {
  it('are the table the server has', () => {
    expect(fixture.faces).toHaveLength(FACE_COUNT);

    for (const { face, drawn, family, weight, italic } of fixture.faces) {
      expect(drawnFace(face)).toBe(drawn);
      expect(faceFamily(face).replaceAll('"', '')).toBe(family);
      expect(faceWeight(face)).toBe(weight);
      expect(faceFont(face, 32).startsWith('italic ')).toBe(italic);
    }

    expect(DRAWN_FACES).toEqual(
      fixture.faces.filter(({ face, drawn }) => face === drawn).map(({ face }) => face),
    );
  });

  it('puts a line’s styles over its brick’s font', () => {
    const semibold = fontOf(1, 2);

    // Bold: 700 whatever the weight; mono: JetBrains Mono at the text's weight
    expect(faceOf(false, false, false, semibold)).toBe(semibold);
    expect(faceOf(true, false, false, semibold)).toBe(fontOf(1, 3));
    expect(faceOf(false, false, true, semibold)).toBe(fontOf(2, 2));
    // Italic: 400 or 700, the nearest; Caveat stays upright
    expect(faceOf(false, true, false, semibold)).toBe(fontOf(1, 3) | FACE_ITALIC);
    expect(faceOf(false, true, false, fontOf(1, 1))).toBe(fontOf(1, 0) | FACE_ITALIC);
    expect(faceOf(false, true, false, fontOf(3, 0))).toBe(fontOf(3, 0));
  });

  it('thins the thin faces alone, never Inter nor JetBrains Mono, in which older texts are', () => {
    const thinned = DRAWN_FACES.filter((face) => thinningOf(face) > 0);

    expect(thinned).toEqual([
      fontOf(1, 0),
      fontOf(3, 0),
      fontOf(1, 1),
      fontOf(3, 3),
      fontOf(1, 0) | FACE_ITALIC,
    ]);
  });

  it('writes the CSS font, its line height when asked', () => {
    expect(faceFont(0, 14)).toBe('400 14px Inter');
    expect(faceFont(fontOf(1, 2), 14, 21)).toBe('600 14px / 21px "Source Serif 4"');
    expect(faceFont(fontOf(3, 1), 18)).toBe('400 18px "Caveat"');
  });
});
