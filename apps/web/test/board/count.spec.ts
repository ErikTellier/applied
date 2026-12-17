// A number field that counts (docs/specs/variables-and-prefabs.md, item 8): absolute values and
// expressions, changes of the field's own value, percents of it, the field's unit taken off, and
// what is refused (no eval: nothing but numbers comes out).
import { countedValue, parseCount } from '../../src/board/count.js';

describe('parseCount', () => {
  it('reads a value of its own and expressions, with their precedence and brackets', () => {
    expect(countedValue('120', 7)).toBe(120);
    expect(countedValue('24*3+8', 7)).toBe(80);
    expect(countedValue('2+3*4', 7)).toBe(14);
    expect(countedValue('(2+3)*4', 7)).toBe(20);
    expect(countedValue('10/4', 7)).toBe(2.5);
    expect(countedValue('1 240', 7)).toBe(1240);
    expect(countedValue('1,5', 7)).toBe(1.5);
    expect(countedValue('3 × 4 ÷ 2', 7)).toBe(6);
    expect(parseCount('24*3+8')?.relative).toBe(false);
  });

  it('starts from the field’s own value after an operator', () => {
    expect(countedValue('+50', 100)).toBe(150);
    expect(countedValue('-8', 100)).toBe(92);
    expect(countedValue('*2', 100)).toBe(200);
    expect(countedValue('/3', 90)).toBe(30);
    expect(countedValue('+2*5', 100)).toBe(110);
    expect(parseCount('+50')?.relative).toBe(true);
    // Each object of a selection from its own
    const count = parseCount('*2');
    expect([10, 25].map((own) => count?.of(own))).toEqual([20, 50]);
  });

  it('takes a percent of what the field holds', () => {
    expect(countedValue('50%', 300)).toBe(150);
    expect(countedValue('+10%', 200)).toBe(220);
    expect(countedValue('100%-20', 200)).toBe(180);
    expect(parseCount('50%')?.relative).toBe(true);
  });

  it('reads the shown minus sign as a negative value, not a change', () => {
    expect(countedValue('−20', 100)).toBe(-20);
    expect(countedValue('−1 240', 100)).toBe(-1240);
    expect(countedValue('5−2', 100)).toBe(3);
    expect(parseCount('−20')?.relative).toBe(false);
  });

  it('takes the field’s unit off its end, so a percent field reads its value', () => {
    expect(countedValue('50 %', 80, ' %')).toBe(50);
    expect(countedValue('50%', 80, '%')).toBe(50);
    expect(countedValue('45°', 10, '°')).toBe(45);
    expect(countedValue('+10 %', 80, ' %')).toBe(90);
  });

  it('refuses anything else, and gives NaN for a division by zero', () => {
    for (const text of ['', 'abc', '2+', '(2', '2)', '**2', 'alert(1)', '1e3', '2..3']) {
      expect(parseCount(text)).toBeUndefined();
    }

    expect(countedValue('/0', 10)).toBeNaN();
    expect(countedValue('nope', 10)).toBeNaN();
  });
});
