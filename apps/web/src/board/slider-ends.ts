// The slider of a value (docs/specs/formulas-for-people.md, item 50): where it goes from and to, by how much,
// and how the number it stands at is written. Pure.

/** Where a slider goes, and its step. */
export interface SliderEnds {
  from: number;
  to: number;
  step: number;
}

// How many places a slider has at least
const PLACES = 100;

// 1, 2 or 5 times a power of ten, at most `value`
function nice(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  const times = value / power;
  return (times >= 5 ? 5 : times >= 2 ? 2 : 1) * power;
}

/**
 * stepOf
 *
 * Args:    span: how far a slider goes; value: the number it changes
 * Returns: its step, a round one; a whole number goes by whole numbers when there are enough of them
 */
export function stepOf(span: number, value: number): number {
  const step = nice(span / PLACES);
  return Number.isInteger(value) && span >= 10 ? Math.max(1, step) : step;
}

/**
 * sliderEnds
 *
 * Args:    value: a number
 * Returns: from 0 to twice the value in two figures, or the other way below 0; 0 to 10 for 0
 */
export function sliderEnds(value: number): SliderEnds {
  const far = value === 0 ? 10 : Number((Math.abs(value) * 2).toPrecision(2));

  return {
    from: value < 0 ? -far : 0,
    to: value < 0 ? 0 : far,
    step: stepOf(far, value),
  };
}

/** A slider's number without the noise of its steps: 0.30000000000000004 is 0.3. */
export const steady = (value: number): string => String(Number(value.toPrecision(10)));
