// What is pasted into a note (docs/specs/notes.md, use case 3): HTML from the web, Word and Google
// Docs, and spreadsheet cells, turned into Markdown.
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, looksRich, tsvToMarkdown } from '../../src/notes/paste.js';

describe('htmlToMarkdown', () => {
  it('keeps the headings, lists, emphasis and links of a web page', () => {
    const html =
      '<h2>Setup</h2><p>Install <strong>Node</strong> then read <a href="https://nodejs.org/docs">the docs</a>.</p>' +
      '<ul><li>One</li><li>Two <em>now</em></li></ul><ol><li>First</li></ol>' +
      '<blockquote><p>Said once</p></blockquote><pre><code>npm i</code></pre><p><del>old</del></p>';
    expect(htmlToMarkdown(html)).toBe(
      [
        '## Setup',
        '',
        'Install **Node** then read [the docs](https://nodejs.org/docs).',
        '',
        '- One',
        '- Two *now*',
        '',
        '1. First',
        '',
        '> Said once',
        '',
        '```',
        'npm i',
        '```',
        '',
        '~~old~~',
      ].join('\n'),
    );
  });

  it('reads Google Docs: styled spans, and its wrapping <b> that is not bold', () => {
    const html =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1">' +
      '<p dir="ltr"><span style="font-weight:700;">Bold</span><span style="font-weight:400;"> and </span>' +
      '<span style="font-style:italic;font-weight:400;">italic</span><span> and </span>' +
      '<span style="text-decoration:line-through;">gone</span></p></b>';
    expect(htmlToMarkdown(html)).toBe('**Bold** and *italic* and ~~gone~~');
  });

  it('makes a table of a spreadsheet copy, without a header row of its own', () => {
    const html =
      '<table><tr><td>Name</td><td>Owner</td></tr><tr><td>API</td><td>Erik | Sam</td></tr></table>';
    expect(htmlToMarkdown(html)).toBe(
      '| Name | Owner       |\n| ---- | ----------- |\n| API  | Erik \\| Sam |',
    );
  });

  it('keeps task boxes, drops scripts, local images and links that go nowhere', () => {
    expect(
      htmlToMarkdown(
        '<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> To do</li></ul>',
      ),
    ).toBe('- [x] Done\n- [ ] To do');
    expect(
      htmlToMarkdown(
        '<p><a href="javascript:alert(1)">Click</a> <img src="file:///C:/x.png" alt="x">' +
          '<img src="https://e.dev/a.png" alt="A"></p><script>bad()</script>',
      ),
    ).toBe('Click ![A](https://e.dev/a.png)');
  });
});

describe('looksRich', () => {
  it('tells formatted HTML from code copied as colored text', () => {
    expect(looksRich('<h1>Title</h1>')).toBe(true);
    expect(looksRich('<span style="font-weight:700">x</span>')).toBe(true);
    expect(looksRich('<div><span style="color:#569cd6">const</span> a = 1;</div>')).toBe(false);
  });
});

describe('tsvToMarkdown', () => {
  it('makes a table of cells copied from a spreadsheet', () => {
    expect(tsvToMarkdown('Task\tOwner\r\nWrite\tErik\r\nTest\t\r\n')).toBe(
      '| Task  | Owner |\n| ----- | ----- |\n| Write | Erik  |\n| Test  |       |',
    );
  });

  it('leaves text that is not a grid of cells', () => {
    expect(tsvToMarkdown('One line\twith a tab')).toBeNull();
    expect(tsvToMarkdown('a\tb\nc')).toBeNull();
    expect(tsvToMarkdown('a\tb\nc\td\te')).toBeNull();
  });
});
