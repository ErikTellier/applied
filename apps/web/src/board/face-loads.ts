// Which of the texts' faces are loaded, and in what order they load (docs/specs/typography.md, As
// built): Inter 400 first, which nearly every text is in, then the faces the texts in view ask
// for, then every other. So a page's texts show as soon as their own faces are there, rather than
// once all of them are. A text met in a face not loaded yet is left out, and whoever draws it
// keeps the faces it waits for, a bit a face, and draws it once one of them is loaded. The
// widths that are saved (a brick grown to its text) wait for every face (complete): none is ever
// measured in a fallback font. Kept apart from the browser's fonts, so it is tested without them.
import { DRAWN_FACES, drawnFace, MATH_FACE, PLOT_FACE, SURFACE_FACE } from './text-faces.js';

// The maths font's bit: that of a face no font of its own draws (the hand in 500), there being 32 bits for
// the texts' 32 faces
const MATH_BIT = 1 << 7;

// The plots' code's: that of the hand in 600, which has none either
const PLOT_BIT = 1 << 11;

// The surfaces' code's: that of the hand in 500, slanted
const SURFACE_BIT = 1 << 23;

const bitOf = (face: number): number =>
  face === MATH_FACE
    ? MATH_BIT
    : face === PLOT_FACE
      ? PLOT_BIT
      : face === SURFACE_FACE
        ? SURFACE_BIT
        : 1 << face;

// Every face a text may be in that has a font of its own, a bit a face: the maths font is not one, no width
// saved being measured in it
const ALL_FACES = DRAWN_FACES.reduce((mask, face) => mask | bitOf(face), 0);

/**
 * FaceLoads
 *
 * Usage:  `new FaceLoads(load)`: load, starts a face's loading; onLoaded, called at each face loaded.
 *         ask(0) before the first text, has() at each face a text is measured or drawn in, askAll()
 *         once the texts in view have asked for theirs.
 */
export class FaceLoads {
  /** The faces loaded, a bit a face: what a text waits for is compared with it. */
  loaded = 0;
  /** The faces asked of has() and not loaded, since it was last set to 0, a bit a face. */
  missing = 0;
  /** Called when a face has just been loaded: the texts waiting for it can be drawn. */
  onLoaded: () => void = () => undefined;
  private readonly asked = new Map<number, Promise<void>>();

  constructor(private readonly load: (face: number) => Promise<unknown>) {}

  /** Whether every face is loaded: a width may then be saved, whatever its text's face. */
  get complete(): boolean {
    return (this.loaded & ALL_FACES) === ALL_FACES;
  }

  /**
   * has
   *
   * Args:    face: a face a text is in
   * Returns: whether the face that draws it is loaded; when not, it is asked for and added to
   *          `missing`
   */
  has(face: number): boolean {
    const drawn = drawnFace(face);
    const bit = bitOf(drawn);

    if ((this.loaded & bit) !== 0) {
      return true;
    }

    this.missing |= bit;
    // One that fails leaves its texts out, the others drawn
    this.ask(drawn).catch(() => undefined);

    return false;
  }

  /**
   * ask
   *
   * Args:    face: a face that has a font of its own
   * Returns: once it is loaded, its loading started at the first call alone; rejected if it fails
   */
  ask(face: number): Promise<void> {
    let asked = this.asked.get(face);

    if (!asked) {
      asked = this.load(face).then(() => {
        this.loaded |= bitOf(face);
        this.onLoaded();
      });
      this.asked.set(face, asked);
    }

    return asked;
  }

  /**
   * askAll
   *
   * Returns: once every face is loaded, those already asked for before the others start; rejected if one
   *          fails
   */
  async askAll(): Promise<void> {
    await Promise.allSettled(this.asked.values());
    await Promise.all(DRAWN_FACES.map((face) => this.ask(face)));
  }
}
