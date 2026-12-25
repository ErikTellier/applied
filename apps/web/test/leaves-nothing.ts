// After each test file (vitest.config.ts, setupFiles): what it leaves behind fails it, by name. The files share their
// worker (isolate: false), so a page left drawn, a global left faked or a storage left written failed another file, now
// and then, by which one came next. This says it every time, of the file that is the cause.
import { afterAll, expect } from 'vitest';

// The globals the tests fake
const FAKED = [
  'fetch',
  'EventSource',
  'document',
  'Path2D',
  'ResizeObserver',
  'setTimeout',
  'Date',
];
const valuesOf = (): unknown[] =>
  FAKED.map((name) => (globalThis as Record<string, unknown>)[name]);

const before = valuesOf();

afterAll(() => {
  const now = valuesOf();
  const left = FAKED.filter((_, at) => now[at] !== before[at]).map((name) => `the global ${name}`);

  if (typeof window !== 'undefined') {
    left.push(
      ...[...document.body.children].map((one) => `in the page: ${one.outerHTML.slice(0, 80)}`),
    );
    left.push(...Object.keys(window.localStorage).map((key) => `stored: ${key}`));
  }

  expect(left, 'What this file leaves to the next one').toEqual([]);
});
