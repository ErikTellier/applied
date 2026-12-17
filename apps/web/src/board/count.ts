// A number field that counts (docs/specs/variables-and-prefabs.md, item 8): what is typed in a field
// of the inspector read as an absolute value ("24*3+8") or as a change of what the field holds
// ("+50", "-8", "*2", "/3", "50%"), so that several objects each start from their own value. A
// small parser by recursive descent over + - * / ( ) and %, never `eval`: a field's text is the
// person's, and nothing but numbers comes out of it. Pure.
import type { InspectorProperty } from './inspector-edits.js';
import type { ChildState, InspectorState } from './inspector-state.js';

/**
 * Count
 *
 * Usage:  a typed text read.
 * Fields:
 *   - relative: whether it starts from what the field holds (an operator first, or a percent)
 *   - of:       the value it gives from what the field holds (ignored when not relative); NaN for
 *               a division by zero
 */
export interface Count {
  relative: boolean;
  of: (own: number) => number;
}

// One step of the text: a number, an operator, a bracket or a percent
type Token =
  | { kind: 'number'; value: number }
  | { kind: 'op'; op: '+' | '-' | '*' | '/' }
  | { kind: '(' }
  | { kind: ')' }
  | { kind: '%' };

// An expression read: what it gives from the field's own value, and whether it reads that value
interface Read {
  of: (own: number) => number;
  owned: boolean;
}

// The signs a keyboard or a shown number may give, as the parser reads them. The field shows its
// negative numbers with a true minus sign (shownNumber), so that one is a negative value typed
// again, not a subtraction from the field's own: "−20" is -20, "-20" is 20 less
const SIGNS: Readonly<Record<string, Token>> = {
  '+': { kind: 'op', op: '+' },
  '-': { kind: 'op', op: '-' },
  '*': { kind: 'op', op: '*' },
  '×': { kind: 'op', op: '*' },
  x: { kind: 'op', op: '*' },
  '/': { kind: 'op', op: '/' },
  '÷': { kind: 'op', op: '/' },
  '(': { kind: '(' },
  ')': { kind: ')' },
  '%': { kind: '%' },
};

// The text cut into tokens; undefined for anything else in it
function tokens(text: string): Token[] | undefined {
  const out: Token[] = [];
  let at = 0;

  while (at < text.length) {
    const char = text.charAt(at);

    if (/\s/.test(char)) {
      at += 1;
      continue;
    }

    // A shown minus sign starts a negative number, where a number may stand
    if (char === '−') {
      const last = out.at(-1);

      if (last && (last.kind === 'number' || last.kind === ')' || last.kind === '%')) {
        out.push({ kind: 'op', op: '-' });
        at += 1;
        continue;
      }

      const number = /^−\s*(\d+(?:[.,]\d*)?|[.,]\d+)/.exec(text.slice(at));

      if (!number?.[1]) {
        return undefined;
      }

      out.push({ kind: 'number', value: -Number(number[1].replace(',', '.')) });
      at += number[0].length;
      continue;
    }

    const number = /^(\d+(?:[.,]\d*)?|[.,]\d+)/.exec(text.slice(at));

    if (number?.[1]) {
      out.push({ kind: 'number', value: Number(number[1].replace(',', '.')) });
      at += number[0].length;
      continue;
    }

    const sign = SIGNS[char.toLowerCase()];

    if (!sign) {
      return undefined;
    }

    out.push(sign);
    at += 1;
  }

  return out;
}

/**
 * parseCount
 *
 * Args:    text: what was typed in a number field; unit: the field's unit as it shows it ("%",
 *          " %", "°"), taken off the end before reading, so that "50 %" in an opacity field is 50
 * Returns: the count, or undefined for a text that is no number nor expression. An operator first
 *          applies to the field's own value with what follows ("+50", "*2", "-8"); a percent is of
 *          the field's own value ("50%", "+10%"); anything else is a value of its own
 */
export function parseCount(text: string, unit?: string): Count | undefined {
  let typed = text.trim();
  const ending = unit?.trim();

  if (ending && typed.endsWith(ending)) {
    typed = typed.slice(0, -ending.length).trim();
  }

  // The thousands apart as the field shows them ("1 240") are one number
  const all = tokens(typed.replace(/(\d)\s+(?=\d)/g, '$1'));

  if (!all || all.length === 0) {
    return undefined;
  }

  const [first] = all;
  // "+50", "-8", "*2", "/3": what the field holds, then the rest
  const leading = first?.kind === 'op' ? first.op : undefined;
  const parser = new Parser(leading === undefined ? all : all.slice(1));
  const read = parser.expression();

  if (!read || !parser.done()) {
    return undefined;
  }

  if (leading === undefined) {
    return { relative: read.owned, of: read.of };
  }

  const rest = read.of;
  const of = (own: number): number => operate(leading, own, rest(own));
  return { relative: true, of };
}

/**
 * countedValue
 *
 * Args:    text: what was typed; own: what the field holds; unit: as parseCount takes it
 * Returns: the value it gives, NaN for a text that is no count
 */
export function countedValue(text: string, own: number, unit?: string): number {
  return parseCount(text, unit)?.of(own) ?? Number.NaN;
}

function operate(op: '+' | '-' | '*' | '/', left: number, right: number): number {
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? Number.NaN : left / right;
  }
}

// The grammar: expression = term (('+' | '-') term)*; term = factor (('*' | '/') factor)*;
// factor = ('+' | '-') factor | '(' expression ')' '%'? | number '%'?
class Parser {
  private at = 0;

  constructor(private readonly all: readonly Token[]) {}

  done(): boolean {
    return this.at === this.all.length;
  }

  expression(): Read | undefined {
    return this.chain(() => this.term(), ['+', '-']);
  }

  private term(): Read | undefined {
    return this.chain(() => this.factor(), ['*', '/']);
  }

  // Operands joined left to right by the operators given
  private chain(
    operand: () => Read | undefined,
    ops: readonly ('+' | '-' | '*' | '/')[],
  ): Read | undefined {
    let left = operand();

    while (left) {
      const next = this.all[this.at];

      if (next?.kind !== 'op' || !ops.includes(next.op)) {
        return left;
      }

      this.at += 1;
      const right = operand();

      if (!right) {
        return undefined;
      }

      const [a, b, op] = [left.of, right.of, next.op];
      left = { of: (own) => operate(op, a(own), b(own)), owned: left.owned || right.owned };
    }

    return undefined;
  }

  private factor(): Read | undefined {
    const next = this.all[this.at];

    if (next?.kind === 'op' && (next.op === '+' || next.op === '-')) {
      this.at += 1;
      const inner = this.factor();

      if (!inner) {
        return undefined;
      }

      const sign = next.op === '-' ? -1 : 1;
      return { of: (own) => sign * inner.of(own), owned: inner.owned };
    }

    let read: Read | undefined;

    if (next?.kind === 'number') {
      this.at += 1;
      const { value } = next;
      read = { of: () => value, owned: false };
    } else if (next?.kind === '(') {
      this.at += 1;
      read = this.expression();

      if (!read || this.all[this.at]?.kind !== ')') {
        return undefined;
      }

      this.at += 1;
    } else {
      return undefined;
    }

    // A percent of what the field holds
    if (this.all[this.at]?.kind === '%') {
      this.at += 1;
      const share = read.of;
      return { of: (own) => (share(own) / 100) * own, owned: true };
    }

    return read;
  }
}

// The state's name of a property whose own does not match it
const STATE_OF: Readonly<Partial<Record<InspectorProperty, string>>> = {
  widthRatio: 'width',
  heightRatio: 'height',
  lookCorners: 'radius',
  lookSlant: 'slant',
  lookPoints: 'points',
  lookOpacity: 'opacity',
};

/**
 * ownNumber
 *
 * Args:    state: the inspector's state of one object alone, with what it asks of its layout;
 *          property: a number field's
 * Returns: the value the field would show for it, undefined when it shows none
 * Purpose: a change typed while the objects differ starts from each one's own (editEach)
 */
export function ownNumber(
  state: Partial<InspectorState> & { child?: ChildState | undefined },
  property: InspectorProperty,
): number | undefined {
  const name = STATE_OF[property] ?? property;
  const value =
    (state as Record<string, unknown>)[name] ??
    (state.child as Record<string, unknown> | undefined)?.[name];

  return typeof value === 'number' ? value : undefined;
}
