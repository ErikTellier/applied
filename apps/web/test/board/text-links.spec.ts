// @vitest-environment jsdom
// The checkboxes, the numbers and the links of a text (docs/specs/one-simple-app.md, items 23 to 26): what is typed at
// a line's start and what Enter goes on with, where "@" asks and what it lists, what an address typed or pasted
// becomes, the part of a text under a press, and the address of an object.
import { textSizeCode } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { splitRuns, writeLink } from '@applied/contracts/rich-text';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkedBy, objectAddress } from '../../src/api/links.js';
import { choicesOf } from '../../src/board/link-list.js';
import {
  enterInList,
  tickedLine,
  toggleAll,
  toggleCovered,
  typedList,
} from '../../src/board/rich-edits.js';
import { CHECK_INDENT, layoutText, LINK_PAD, rowStart } from '../../src/board/text-layout.js';
import * as hits from '../../src/board/hit-test.js';
import type { HitSource } from '../../src/board/hit-test.js';
import { partAt, TextParts } from '../../src/board/text-parts.js';
import { addressAt, askedAt, pastedLink } from '../../src/board/typed-links.js';

// A text whose caret is at "|"
const at = (marked: string): { text: string; start: number; end: number } => {
  const start = marked.indexOf('|');
  return { text: marked.replace('|', ''), start, end: start };
};
const shown = (selection: { text: string; start: number } | undefined): string | undefined =>
  selection &&
  `${selection.text.slice(0, selection.start)}|${selection.text.slice(selection.start)}`;

describe('the lists', () => {
  it('makes a checkbox of "[] " just typed at a line\'s start, and of nothing else', () => {
    expect(shown(typedList(at('a\n[] |b'), 'a\n[]b', false))).toBe('a\n- [ ] |b');
    expect(shown(typedList(at('[x] |'), '[x]', false))).toBe('- [x] |');
    expect(shown(typedList(at('- [] |'), '- []', true))).toBe('- [ ] |');
    expect(typedList(at('a [] |'), 'a []', false)).toBeUndefined();
    // Taken back by an undo: not typed again
    expect(typedList(at('[] |'), '- [ ] ', true)).toBeUndefined();
  });

  it('goes on with a checkbox not ticked, ends on an empty one', () => {
    expect(shown(enterInList(at('- [x] **ab|cd**')))).toBe('- [x] **ab**\n- [ ] **|cd**');
    expect(shown(enterInList(at('- [ ] a\n- [ ] |')))).toBe('- [ ] a\n|');
  });

  it('goes on with the next number, those after it in order, and ends on an empty one', () => {
    expect(shown(enterInList(at('1. a|\n2. b\nc')))).toBe('1. a\n2. |\n3. b\nc');
    expect(shown(enterInList(at('9. a|')))).toBe('9. a\n10. |');
    expect(shown(enterInList(at('1. a\n2. |')))).toBe('1. a\n|');
    expect(enterInList(at('2026 a|'))).toBeUndefined();
  });

  it('puts the numbers in order once a line has gone, in a rich text alone', () => {
    const typed = at('1. a\n3. c|\n4. d');
    expect(shown(typedList(typed, '1. a\n2. b\n3. c\n4. d', true))).toBe('1. a\n2. c|\n3. d');
    expect(typedList(typed, '1. a\n2. b\n3. c\n4. d', false)).toBeUndefined();
    expect(typedList(typed, '1. a\n3. \n4. d', true)).toBeUndefined();
  });

  it('makes lines a list and plain again from the bar', () => {
    expect(toggleAll('- a\nb', 'number')).toBe('1. a\n2. b');
    expect(toggleAll('1. a\n2. b', 'number')).toBe('a\nb');
    expect(toggleAll('1. a\n- [x] b', 'check')).toBe('- [ ] a\n- [x] b');
    expect(toggleAll('- [x] a', 'check')).toBe('a');
    expect(shown(toggleCovered(at('1. a\nb|c'), 'number'))).toBe('1. a\n2. b|c');
    expect(shown(toggleCovered(at('1. a|b'), 'number'))).toBe('a|b');
    expect(shown(toggleCovered(at('a|b'), 'check'))).toBe('- [ ] a|b');
  });

  it('ticks the checkbox pressed alone', () => {
    const text = '- a\n- [ ] b\n- [ ] **c**';
    expect(tickedLine(text, 1)).toBe('- a\n- [ ] b\n- [x] **c**');
    expect(tickedLine(tickedLine(text, 1), 1)).toBe(text);
  });
});

describe('the links typed', () => {
  it('asks from an "@" that starts a word, up to the caret on its line', () => {
    expect(askedAt('see @the pl', 11)).toBe(4);
    expect(askedAt('(@', 2)).toBe(1);
    expect(askedAt('me@home', 7)).toBeUndefined();
    expect(askedAt('@ a', 3)).toBeUndefined();
    expect(askedAt('@a\nb', 4)).toBeUndefined();
  });

  it('makes a link of a web address, without what ends its sentence, http and https alone', () => {
    const url = 'https://example.com/a';
    expect(addressAt(`see ${url}).`, url.length + 6)).toEqual({
      start: 4,
      end: 4 + url.length,
      link: writeLink({ kind: 'web', url }, 0, url),
    });

    for (const text of ['javascript:alert(1)', 'file:///c:/a', 'example.com', 'https://', '']) {
      expect(addressAt(text, text.length), text).toBeUndefined();
    }
  });

  it('lists the pages before a letter, then what is called so, a word that starts so first', () => {
    const pages = [
      { id: 1, title: 'Plan' },
      { id: 2, title: 'The plan of old' },
      { id: 3, title: 'Explanations' },
    ];
    const values = [{ id: 7, name: 'Plan mass', worth: '3 kg' }];
    const found = [
      { kind: 'brick' as const, id: 5, text: '\n The planner\nof all', page: 2 },
      { kind: 'arrow' as const, id: 6, text: 'plan', page: 2 },
    ];
    expect(choicesOf('', pages, [], values).map(({ name }) => name)).toEqual([
      'Plan',
      'The plan of old',
      'Explanations',
    ]);
    expect(choicesOf('plan', pages, found, values)).toEqual([
      { kind: 'page', id: 1, name: 'Plan', where: 'Page' },
      { kind: 'page', id: 2, name: 'The plan of old', where: 'Page' },
      { kind: 'value', id: 7, name: 'Plan mass', where: '3 kg' },
      { kind: 'object', id: 5, name: 'The planner', where: 'The plan of old' },
      { kind: 'page', id: 3, name: 'Explanations', where: 'Page' },
    ]);
  });
});

describe('the links pasted', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const clipboard = (text: string, own = ''): DataTransfer =>
    ({ getData: (type: string) => (type === 'text/plain' ? text : own) }) as DataTransfer;
  const url = 'https://example.com/a';

  it('makes one web address a link, over the words chosen when there are some', () => {
    expect(pastedLink(clipboard(` ${url}\n`), '')).toBe(writeLink({ kind: 'web', url }, 0, url));
    expect(pastedLink(clipboard(url), 'the shop')).toBe(
      writeLink({ kind: 'web', url }, 0, 'the shop'),
    );
    expect(pastedLink(clipboard(`see ${url}`), '')).toBeUndefined();
    expect(pastedLink(clipboard(url, 'a text of the app'), '')).toBeUndefined();
  });

  it('makes the address of an object of the project a link to it, one of another project an address', async () => {
    const own = objectAddress('/?page=3&in=4', 12);
    expect(linkedBy(own)).toEqual({ kind: 'object', id: 12 });
    expect(linkedBy(objectAddress('/?page=3', 12).replace(/&.*/u, ''))).toEqual({
      kind: 'page',
      id: 3,
    });
    expect(linkedBy('https://example.com/?page=3')).toBeUndefined();
    expect(linkedBy(window.location.href)).toBeUndefined();

    const answers = [
      { ok: true, status: 200, json: () => Promise.resolve({ text: 'Judge', page: 3 }) },
      { ok: false, status: 404 },
    ];
    vi.stubGlobal('fetch', () => Promise.resolve(answers.shift()));
    expect(await pastedLink(clipboard(own), '')).toBe(writeLink({ kind: 'object' }, 12, 'Judge'));
    expect(await pastedLink(clipboard(own), '')).toBe(writeLink({ kind: 'web', url: own }, 0, own));
  });
});

describe('a press on a value', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('goes to its page, and only says so when it has none', async () => {
    const link = writeLink({ kind: 'value' }, 7, 'Mass = 3 kg');
    const canvas = document.createElement('canvas');
    const go = vi.fn();
    const notice = vi.fn();
    const fields = {
      x: 0,
      y: 0,
      width: 200,
      height: 80,
      angle: 0,
      shape: 0,
      align: 1,
      textSize: 0,
      textPx: 20,
    };
    const parts = new TextParts({
      canvas,
      view: () => ({ centerX: 100, centerY: 40, scale: 1 }),
      viewport: () => ({ width: 200, height: 80 }),
      hitSource: {} as HitSource,
      chooses: () => true,
      hovered: () => '#1',
      fieldsOf: () => ({ ...fields, text: link, rich: true }) as unknown as BrickFields,
      isLocked: () => false,
      measure: () => (words) => Array.from(words).length / 2,
      write: vi.fn(),
      go,
      notice,
    });
    vi.spyOn(hits, 'brickAt').mockReturnValue({ key: '#1' } as ReturnType<typeof hits.brickAt>);
    parts.listen();
    const press = (): void => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new MouseEvent(type, { button: 0 });
        Object.defineProperties(event, { offsetX: { value: 100 }, offsetY: { value: 40 } });
        canvas.dispatchEvent(event);
      }
    };
    const answer = (page: number | null): void => {
      vi.stubGlobal('fetch', () =>
        Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ text: '', page }) }),
      );
    };

    answer(4);
    press();
    await vi.waitFor(() => {
      expect(go).toHaveBeenCalledWith({ text: '', page: 4 });
    });
    answer(null);
    press();
    await vi.waitFor(() => {
      expect(notice).toHaveBeenCalledWith('This value is on no page.');
    });
    expect(go).toHaveBeenCalledTimes(1);
    parts.destroy();
  });
});

describe('partAt', () => {
  // Each letter as wide as half its size
  const measure = (text: string): number => Array.from(text).length / 2;
  const link = writeLink({ kind: 'page' }, 3, 'Plan');
  const text = `- [ ] ab\n- [x] ab ${link} ab\nab`;
  const size = 20;
  const layout = layoutText(text, textSizeCode(0, size), 400, 200, measure, 0, 1, true);
  const rows = layout.rows ?? [];
  const [first] = rows;
  const left = first ? rowStart(first, 0, layout) : 0;
  const middle = (row: number): number => {
    const { top = 0, height = 0 } = rows[row] ?? {};
    return top + height / 2 - (layout.blockHeight ?? 0) / 2;
  };

  it('finds the square of each checkbox, and nothing on its words', () => {
    expect(partAt(text, layout, { x: left + 5, y: middle(0) })).toEqual({ check: 0 });
    expect(partAt(text, layout, { x: left + 5, y: middle(1) })).toEqual({ check: 1 });
    expect(partAt(text, layout, { x: left + 5, y: middle(2) })).toBeUndefined();
    expect(partAt(text, layout, { x: left + 45, y: middle(0) })).toBeUndefined();
  });

  it('starts neighbouring checkboxes together, the block placed as the text is', () => {
    const many = '- [ ] ab\n- [x] abcdefgh\nab\n- [ ] ab';

    for (const align of [0, 2]) {
      const placed = layoutText(many, textSizeCode(0, size), 400, 200, measure, 0, align, true);
      const [one, two, words, alone] = (placed.rows ?? []).map((row) => rowStart(row, 0, placed));
      const block = CHECK_INDENT * size + 4 * size;
      expect(one).toBe(two);
      expect(two).toBe(align === 0 ? -block / 2 : placed.room / 2 - block);
      expect(alone).toBeGreaterThan(one ?? 0);
      expect(words).toBe(align === 0 ? -size / 2 : placed.room / 2 - size);
    }
  });

  it('finds a link on its words and the space beside them', () => {
    // Its checkbox's room, then "ab "
    const from = left + (CHECK_INDENT + 1.5) * size;
    const [run] = splitRuns(link);
    expect(partAt(text, layout, { x: from + 1, y: middle(1) })).toEqual({ link: run });
    const width = (2 + 2 * LINK_PAD) * size;
    expect(partAt(text, layout, { x: from + width - 1, y: middle(1) })).toEqual({ link: run });
    expect(partAt(text, layout, { x: from + width + 1, y: middle(1) })).toBeUndefined();
  });
});
