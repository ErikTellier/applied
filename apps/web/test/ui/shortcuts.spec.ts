// The list of shortcuts (docs/specs/one-simple-app.md, item 33) is never out of date: every key the code listens to
// or shows is in it. The code is read as text: the tools' tables, the conditions of the board's and the window's key
// handlers, and every key written in a string of the interface. A key added there and missing here fails.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXED, RIBBON_COMMANDS } from '../../src/ui/shell/commands.js';
import { shortcutGroups } from '../../src/ui/shell/shortcuts.js';

const SRC = join(import.meta.dirname, '../../src');
const read = (path: string): string => readFileSync(join(SRC, path), 'utf8');

const listed = new Set(shortcutGroups().flatMap(({ lines }) => lines.flatMap(({ keys }) => keys)));

// The text between two marks of a file, both of which must still be there
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(start);
  return text.slice(start, end);
}

// A key's name as the list writes it, from KeyboardEvent.key or .code
const NAMES: Record<string, string> = {
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Slash: '/',
  Backspace: 'Delete',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};
// The same key read by what it writes on another keyboard
const TWINS: Record<string, string> = { '{': '[', '}': ']' };

const nameOf = (key: string): string => {
  const name = NAMES[key] ?? TWINS[key] ?? key.replace(/^(Key|Digit)/u, '');
  return name.length === 1 ? name.toUpperCase() : name;
};

// The keys the conditions of a handler take. `held` is the text that says a modifier is held, or not
function keysIn(
  code: string,
  held: Record<'ctrl' | 'alt' | 'shift', string>,
  ctrl = false,
): string[] {
  const conditions = [...code.matchAll(/if \(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\) \{/gu)];

  return conditions.flatMap(([, condition = '']) => {
    const holds = (key: keyof typeof held): boolean =>
      condition.includes(held[key]) && !condition.includes(`!${held[key]}`);
    const mods = [
      ...(ctrl || holds('ctrl') ? ['Ctrl'] : []),
      ...(holds('alt') ? ['Alt'] : []),
      ...(holds('shift') ? ['Shift'] : []),
    ];
    const keys = [...condition.matchAll(/\b(?:letter|key|code) === '([^']+)'/gu)].map(
      ([, key = '']) => nameOf(key.replaceAll('\\\\', '\\')),
    );
    return [...new Set(keys)].map((key) => [...mods, key].join('+'));
  });
}

// Every source file under some folders
function* files(folders: readonly string[]): Generator<string> {
  for (const folder of folders) {
    for (const entry of readdirSync(join(SRC, folder), { recursive: true, encoding: 'utf8' })) {
      if (/\.tsx?$/u.test(entry)) {
        yield join(folder, entry);
      }
    }
  }
}

describe('the list of shortcuts', () => {
  it('has the key of every command of the table', () => {
    const keys = [...FIXED, ...RIBBON_COMMANDS].flatMap(
      ({ label }) => /\(([^)]+)\)$/u.exec(label)?.[1] ?? [],
    );
    expect(keys.length).toBeGreaterThan(25);
    expect(keys.filter((key) => !listed.has(key))).toEqual([]);
  });

  it("has the tools' letters, on a whiteboard and on a database page", () => {
    const engine = read('board/board-engine.ts');

    for (const table of ['TOOL_KEYS', 'DATABASE_KEYS']) {
      const letters = [
        ...between(engine, `const ${table}: `, '};').matchAll(/^ {2}(\w): '/gmu),
      ].map(([, letter = '']) => letter.toUpperCase());
      expect(letters.length).toBeGreaterThan(9);
      expect(letters.filter((letter) => !listed.has(letter))).toEqual([]);
    }

    const graphs = [...between(engine, 'const GRAPH_KEYS: ', '};').matchAll(/Key(\w):/gu)].map(
      ([, letter = '']) => `Shift+${letter}`,
    );
    expect(graphs).toHaveLength(3);
    expect(graphs.filter((key) => !listed.has(key))).toEqual([]);
  });

  it("has the keys the board's handler takes, with Ctrl and without", () => {
    const held = { ctrl: 'pressed.ctrl', alt: 'pressed.alt', shift: 'pressed.shift' };
    const handler = between(
      read('board/board-engine.ts'),
      'const key = (pressed: KeyInput): boolean => {',
      '// A key the selection takes',
    );
    const [withCtrl = '', without = ''] = handler.split(
      "return tool === 'select' && selectionKey(pressed);",
    );
    const keys = [
      ...keysIn(withCtrl.slice(withCtrl.indexOf('if (pressed.ctrl) {') + 20), held, true),
      ...keysIn(without, held),
    ];
    // Ctrl+0 and Ctrl+= are read by two names, and = is the + of most keyboards
    const taken = new Set(keys.map((key) => (key === 'Ctrl+=' ? 'Ctrl++' : key)));
    expect(taken).toContain('Ctrl+D');
    expect(taken).toContain('Ctrl+Alt+K');
    expect(taken).toContain('Shift+1');
    expect([...taken].filter((key) => !listed.has(key))).toEqual([]);
  });

  it("has the window's keys", () => {
    const held = { ctrl: 'event.ctrlKey', alt: 'event.altKey', shift: 'event.shiftKey' };
    const page = between(
      read('board/board-page.tsx'),
      'const key = event.key.toLowerCase();',
      "window.addEventListener('keydown', onKey);",
    );
    const keys = [
      ...keysIn(page, held),
      ...keysIn(read('ui/shell/shortcuts-open.ts'), held),
      ...keysIn(read('session/commands.ts'), held),
      ...keysIn(read('ui/shell/dock.tsx'), held),
    ];
    expect(keys).toContain('Ctrl+Shift+\\');
    expect(keys).toContain('Alt+Left');
    expect(keys).toContain('Ctrl+/');
    expect(keys.filter((key) => !listed.has(key))).toEqual([]);
  });

  it('has every key the interface writes on a button, in a menu or in a tip', () => {
    const missing: string[] = [];

    for (const file of files(['ui', 'board', 'database', 'session'])) {
      const code = read(file)
        .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
        .replaceAll(/^\s*\/\/.*$|\s\/\/ .*$/gmu, '');

      for (const [, key = ''] of code.matchAll(
        /['"`(]((?:(?:Ctrl|Alt|Shift)\+)+(?:\\\\|[^\s'"`),;]+))/gu,
      )) {
        const name = key.replaceAll('\\\\', '\\');

        if (!listed.has(name)) {
          missing.push(`${file}: ${name}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
