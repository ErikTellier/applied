// What the page reads of a line (src/api/lines.ts): the view its plot was left with.
import { describe, expect, it } from 'vitest';
import { sightOf } from '../../src/api/lines.js';

describe('sightOf', () => {
  it('reads the ends of a plot, and how a surface is turned with them or alone', () => {
    expect(sightOf([-1, 1, 0, 2])).toEqual([-1, 1, 0, 2]);
    expect(sightOf([-1, 1, 0, 2, 0.5, 0.4])).toEqual([-1, 1, 0, 2, 0.5, 0.4]);
    expect(sightOf([null, null, null, null, 0.5, 0.4])).toEqual([null, null, null, null, 0.5, 0.4]);
  });

  it('leaves out what is neither', () => {
    expect(sightOf(undefined)).toBeUndefined();
    expect(sightOf([null, null, null, null])).toBeUndefined();
    expect(sightOf([1, 2])).toBeUndefined();
    expect(sightOf('here')).toBeUndefined();
  });
});
