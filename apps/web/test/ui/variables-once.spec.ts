// What a variables page calculates only when it is asked for (src/ui/variables-page/once.ts).
import { describe, expect, it, vi } from 'vitest';
import { once } from '../../src/ui/variables-page/once.js';

describe('once', () => {
  it('calculates nothing until asked, then once, even when it gives undefined', () => {
    const make = vi.fn((): number | undefined => undefined);
    const given = once(make);
    expect(make).not.toHaveBeenCalled();

    expect(Array.from({ length: 2 }, given)).toEqual([undefined, undefined]);
    expect(make).toHaveBeenCalledTimes(1);
  });
});
