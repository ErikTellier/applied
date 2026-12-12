// The formulas of a note (docs/specs/notes.md, functionality 3): inline and block formulas found
// out of code and links, and those drawn off the cursor.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { drawnMathBlocks, inlineMath, mathBlocks } from '../../src/notes/math.js';
import { parsedState } from '../../src/notes/parsed-state.js';

// The cursor where "|" is written, else at the very start
function stateOf(text: string): EditorState {
  const at = Math.max(0, text.indexOf('|'));
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

const formulas = (text: string): string[] => inlineMath(stateOf(text)).map((math) => math.tex);

describe('math', () => {
  it('finds formulas in a line, not prices, code nor links', () => {
    expect(formulas('Area $\\pi r^2$ and $e = mc^2$.')).toEqual(['\\pi r^2', 'e = mc^2']);
    expect(formulas('It costs $5 and $10, or $ 3 $')).toEqual([]);
    expect(formulas('Paid $20$ for it')).toEqual(['20']);
    expect(formulas('See `$x$` and [$y$](https://x.y)')).toEqual([]);
    expect(formulas('Escaped \\$x$ and a$b$c')).toEqual([]);
  });

  it('finds blocks on one line or several, out of code', () => {
    const doc = 'Intro\n$$\n\\sum_{i=1}^n i\n$$\n$$ a + b $$\n```\n$$\nx\n$$\n```';
    expect(mathBlocks(stateOf(doc)).map((block) => block.tex)).toEqual([
      '\\sum_{i=1}^n i',
      'a + b',
    ]);
    // Not taken for formulas in a line
    expect(formulas('$$ a + b $$')).toEqual([]);
  });

  it('leaves out the code of a long page, past what a new state has parsed', () => {
    const doc = `${'Some text\n\n'.repeat(500)}\`\`\`\n$x$\n$$ y $$\n\`\`\`\n$z$\n$$ w $$`;
    const state = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
    // The parse is done, yet syntaxTree still stops where the state's own parse did
    ensureSyntaxTree(state, doc.length, 5000);
    expect(syntaxTree(state).length).toBeLessThan(doc.indexOf('$'));
    expect(mathBlocks(state).map((block) => block.tex)).toEqual(['w']);
    expect(inlineMath(state).map((math) => math.tex)).toEqual(['z']);
  });

  it('draws a block unless the cursor is in it or it is empty', () => {
    expect(drawnMathBlocks(stateOf('|Intro\n$$\nx^2\n$$')).map((block) => block.tex)).toEqual([
      'x^2',
    ]);
    expect(drawnMathBlocks(stateOf('Intro\n$$\nx|^2\n$$'))).toEqual([]);
    expect(drawnMathBlocks(stateOf('|Intro\n$$\n\n$$'))).toEqual([]);
  });
});
