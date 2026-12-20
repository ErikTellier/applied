// The results of a trial (src/api/line-lookups.ts): read by the line that asks for them.
import { describe, expect, it } from 'vitest';
import { trialResults } from '../../src/api/line-lookups.js';

describe('trialResults', () => {
  it('gives each result once read, the same each time, and nothing for a line not tried', () => {
    const results = trialResults({
      '4': { text: '12 mm', value: 12 },
      '-1': { error: 'no' },
      '5': 3,
    });

    expect(results.get(4)).toEqual({ text: '12 mm', value: 12 });
    expect(results.get(4)).toBe(results.get(4));
    expect(results.get(-1)).toEqual({ error: 'no' });
    expect([4, -1, 5, 6].map((id) => results.has(id))).toEqual([true, true, false, false]);
    expect([5, 6].map((id) => results.get(id))).toEqual([undefined, undefined]);
  });

  it('is empty when the answer has another shape', () => {
    expect(trialResults(undefined).has(4)).toBe(false);
    expect(trialResults([{ text: '1' }]).get(0)).toBeUndefined();
  });
});
