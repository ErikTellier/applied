// A formula set as on paper drawn by the browser (docs/specs/formulas-for-people.md, items 30 and 31): one
// <svg>, its letters and its rules at the places the server gave (board.set-formula.ts), in the colour of the
// text around, and said in words to a screen reader. The bricks' texts (html-texts.ts), the variables pages and the
// formula field draw theirs with it.
import type { SetFormula } from '@applied/contracts/set-formula';
import { MATH_FAMILY } from './text-faces.js';

const SVG = 'http://www.w3.org/2000/svg';

// What is said for a sign, the longest first
const SAID: readonly (readonly [RegExp, string])[] = [
  [/<=|≤/gu, ' at most '],
  [/>=|≥/gu, ' at least '],
  [/<>|!=|≠/gu, ' not equal to '],
  [/=>|⇒/gu, ' implies '],
  [/->|→/gu, ' to '],
  [/\bsqrt\(/gu, ' square root of ('],
  [/\bint\(/gu, ' integral of ('],
  [/\blim\(/gu, ' limit of ('],
  [/\bgrad\(/gu, ' gradient of ('],
  [/\bdiv\(/gu, ' divergence of ('],
  [/\bvec\(/gu, ' vector ('],
  [/\babs\(/gu, ' absolute value of ('],
  [/\bpartial\b|∂/gu, ' partial '],
  [/\^2\b|²/gu, ' squared '],
  [/\^3\b|³/gu, ' cubed '],
  [/\^/gu, ' to the power '],
  [/[*×·]/gu, ' times '],
  [/\//gu, ' over '],
  [/=/gu, ' equals '],
  [/\+/gu, ' plus '],
  [/±/gu, ' plus or minus '],
  [/≈/gu, ' about '],
  [/[-\u2212]/gu, ' minus '],
  [/</gu, ' less than '],
  [/>/gu, ' more than '],
  [/∞/gu, ' infinity '],
  [/_/gu, ' '],
  [/"/gu, ''],
];

/**
 * spoken
 *
 * Args:    typed: a formula as a person types it
 * Returns: it in words, for a screen reader
 */
export function spoken(typed: string): string {
  return SAID.reduce(
    (text, [sign, words]) => text.replace(sign, words),
    typed.replace(/^\s*=/u, ''),
  )
    .replace(/\s+/gu, ' ')
    .trim();
}

const places = (value: number): string => String(Math.round(value * 1000) / 1000);

/**
 * setSvg
 *
 * Args:    set: a formula set; size: the size it is drawn at, in CSS pixels; typed: the formula as typed
 * Returns: its drawing, as wide as it is and as tall as its letters reach
 */
export function setSvg(set: SetFormula, size: number, typed: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  const width = set.width * size;
  const height = (set.ascent + set.descent) * size;
  svg.setAttribute('class', 'set-formula');
  svg.setAttribute('width', places(width));
  svg.setAttribute('height', places(height));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', spoken(typed));
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('font-family', `"${MATH_FAMILY}"`);
  svg.style.overflow = 'visible';

  for (const letter of set.letters) {
    const text = document.createElementNS(SVG, 'text');
    text.setAttribute('x', places(letter.x * size));
    text.setAttribute('y', places((set.ascent + letter.y) * size));
    text.setAttribute('font-size', places(letter.size * size));
    text.textContent = letter.code;
    svg.appendChild(text);
  }

  for (const rule of set.rules) {
    const rect = document.createElementNS(SVG, 'rect');
    rect.setAttribute('x', places(rule.x * size));
    rect.setAttribute('y', places((set.ascent + rule.y) * size));
    rect.setAttribute('width', places(rule.width * size));
    rect.setAttribute('height', places(rule.height * size));
    svg.appendChild(rect);
  }

  return svg;
}
