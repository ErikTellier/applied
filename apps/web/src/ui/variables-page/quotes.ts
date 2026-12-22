// Where a quote in a formula opens a quoted name ('gap-small') and where it is a derivative's prime (f'(x),
// f''(2)). It is the engine's rule, kept in one place for the functions of this folder that read formulas.

// What a prime may follow: a letter, a digit, "_" or the end of a piece (a run of the sign no word has)
const BEFORE_PRIME = /[\p{L}\p{N}_\u2060]/u;

/**
 * isPrime
 *
 * Args:    text: a formula; at: the place of a "'" in it
 * Returns: whether that quote is a prime, which opens no name: it follows a letter, a digit, "_", a piece's end or
 *          another prime; elsewhere a quote opens a quoted name
 */
export function isPrime(text: string, at: number): boolean {
  const before = text[at - 1] ?? '';
  return BEFORE_PRIME.test(before) || (before === "'" && isPrime(text, at - 1));
}

/**
 * quotedEnd
 *
 * Args:    text: a formula; at: the place of a "'" that opens a quoted name
 * Returns: the place after the quote that closes it, a doubled quote inside ('it''s') being a quote of the name;
 *          -1 when it is never closed
 */
export function quotedEnd(text: string, at: number): number {
  for (let end = at + 1; end < text.length; end += 1) {
    if (text[end] === "'") {
      if (text[end + 1] !== "'") {
        return end + 1;
      }

      end += 1;
    }
  }

  return -1;
}
