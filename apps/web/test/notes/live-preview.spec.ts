// The live preview of a note (docs/specs/notes.md, functionality 3): what is drawn over the text
// off and on the cursor's lines, page links and cards (functionality 4), and the headings.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { headingsOf, previewOf, type Preview } from '../../src/notes/live-preview.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function stateOf(doc: string): EditorState {
  const state = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
  return parsedState(state);
}

// Each preview as text: what it covers, quoted
function described(doc: string, active: number[] = []): string[] {
  const state = stateOf(doc);
  const text = (from: number, to: number): string => JSON.stringify(doc.slice(from, to));
  return previewOf(state, new Set(active)).map((item: Preview) => {
    switch (item.kind) {
      case 'line':
        return `line ${String(state.doc.lineAt(item.from).number)} ${item.className}`;
      case 'mark':
        return `${item.className} ${text(item.from, item.to)}`;
      case 'task':
        return `task ${String(item.checked)}`;
      case 'hide':
      case 'bullet':
      case 'rule':
        return `${item.kind} ${text(item.from, item.to)}`;
      case 'page':
      case 'card':
        return `${item.kind} ${String(item.id)} ${JSON.stringify(item.text)}`;
      case 'image':
        return `${item.kind} ${item.url} ${JSON.stringify(item.text)}`;
      case 'date':
        return `date ${item.date}`;
      case 'math':
        return `math ${item.tex}`;
    }
  });
}

describe('live preview', () => {
  it('shows an address written bare in the text as a link, not hidden', () => {
    expect(described('See https://example.com too')).toEqual(['cm-md-link "https://example.com"']);
  });

  it('shows dates written with @ as pills, off the cursor and out of code', () => {
    expect(described('Due @2026-11-15, not `@2026-11-16` nor me@2026-11-17')).toEqual([
      'cm-md-code "`@2026-11-16`"',
      'hide "`"',
      'hide "`"',
      'date 2026-11-15',
    ]);
    expect(described('Due @2026-11-15', [1])).toEqual([]);
    expect(described('Not a day @2026-02-30')).toEqual([]);
  });

  it('hides the marks off the cursor, shows them faint on its line', () => {
    expect(described('## Flow **now**')).toEqual([
      'line 1 cm-md-h2',
      'hide "## "',
      'cm-md-strong "**now**"',
      'hide "**"',
      'hide "**"',
    ]);
    expect(described('## Flow', [1])).toEqual(['line 1 cm-md-h2', 'cm-md-mark "##"']);
  });

  it('shows links as their text', () => {
    expect(described('See [docs](https://x.dev).')).toEqual([
      'cm-md-link "[docs](https://x.dev)"',
      'hide "["',
      'hide "](https://x.dev)"',
    ]);
  });

  it('draws a link to a page as one piece, written out on the cursor line', () => {
    const id = '42';
    expect(described(`Read [the setup](page:${id})`)).toEqual([
      `cm-md-link "[the setup](page:${id})"`,
      `page ${id} "the setup"`,
    ]);
    expect(described(`Read [the setup](page:${id})`, [1])).toEqual([
      `cm-md-link "[the setup](page:${id})"`,
      'cm-md-mark "["',
      'cm-md-mark "]"',
      'cm-md-mark "("',
      `cm-md-mark "page:${id}"`,
      'cm-md-mark ")"',
    ]);
  });

  it('shows images in place, written out on the cursor line', () => {
    const url = '/v1/images/12';
    expect(described(`![screen](${url})`)).toEqual([`image ${url} "screen"`]);
    expect(described(`![screen](${url})`, [1])).toEqual([
      'cm-md-mark "!["',
      'cm-md-mark "]"',
      'cm-md-mark "("',
      `cm-md-mark "${url}"`,
      'cm-md-mark ")"',
    ]);
    expect(described('![photo](https://example.com/a.png)')).toEqual([
      'image https://example.com/a.png "photo"',
    ]);
    // Neither the project's own picture nor on the web: the text alone
    expect(described('![logo](logo.png)')).toEqual([
      'hide "!["',
      'hide "]"',
      'hide "("',
      'hide "logo.png"',
      'hide ")"',
    ]);
  });

  it("draws a page's card in place of its image, written out on the cursor line", () => {
    expect(described('![Plan](page:7)')).toEqual(['card 7 "Plan"']);
    expect(described('![Plan](page:7)', [1])).toEqual([
      'cm-md-mark "!["',
      'cm-md-mark "]"',
      'cm-md-mark "("',
      'cm-md-mark "page:7"',
      'cm-md-mark ")"',
    ]);
  });

  it('leaves "[text]" without a URL as written, as in a callout', () => {
    expect(described('> [!TIP] Keys')).toEqual(['line 1 cm-md-quote', 'hide "> "']);
  });

  it('draws bullets, boxes and done tasks', () => {
    expect(described('- one\n- [x] two\n- [ ] three')).toEqual([
      'bullet "-"',
      'hide "- "',
      'task true',
      'cm-md-done "two"',
      'hide "- "',
      'task false',
    ]);
  });

  it('marks the lines of code blocks and keeps their fences faint', () => {
    expect(described('```ts\nconst a = 1;\n```')).toEqual([
      'line 1 cm-md-codeblock',
      'line 1 cm-md-codeblock-start',
      'line 2 cm-md-codeblock',
      'line 3 cm-md-codeblock',
      'line 3 cm-md-codeblock-end',
      'cm-md-fence "```"',
      'cm-md-fence "ts"',
      'cm-md-fence "```"',
    ]);
  });

  it('lists the headings for the outline', () => {
    const state = stateOf(
      '# Guide\n\ntext\n\n## Flow ##\n\n```\n# not a heading\n```\n> ### Quoted',
    );
    expect(headingsOf(state)).toEqual([
      { level: 1, text: 'Guide', from: 0 },
      { level: 2, text: 'Flow', from: 15 },
      { level: 3, text: 'Quoted', from: 53 },
    ]);
  });
});
