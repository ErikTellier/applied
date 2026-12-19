// The font of the formulas set as on paper (docs/specs/formulas-for-people.md, item 30): STIX Two Math, cut to
// the signs a formula may hold (scripts/math-font.py), under the OFL (public/licenses). Loaded with the first
// formula a page shows, never with a board that has none; and with it the code that draws one in the browser.
import type { setSvg } from './set-svg.js';
import { MATH_FAMILY } from './text-faces.js';

let loading: Promise<unknown> | undefined;
let drawing: typeof setSvg | undefined;

/** What draws a formula in the browser, undefined until its font is loaded. */
export const formulaDrawing = (): typeof setSvg | undefined => drawing;

/**
 * loadMathFont
 *
 * Returns: once the formulas' font and their drawing are loaded, asked for at the first call alone; rejected if it fails, and
 *          asked for again at the next call
 */
export function loadMathFont(): Promise<unknown> {
  loading ??= Promise.all([
    new FontFace(
      MATH_FAMILY,
      `url(${new URL('./fonts/stix-two-math.woff2', import.meta.url).href}) format("woff2")`,
    ).load(),
    import('./set-svg.js'),
  ])
    .then(([font, code]) => {
      drawing = code.setSvg;
      document.fonts.add(font);
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });

  return loading;
}
