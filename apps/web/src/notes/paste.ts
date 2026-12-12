// What is pasted into a note, turned into Markdown (docs/specs/notes.md, use case 3): HTML copied
// from the web, Google Docs or Word keeps its headings, lists, emphasis, links and tables; cells
// copied from a spreadsheet become a table.
import TurndownService from 'turndown';
import { toMarkdown, type Grid } from './table-model.js';

// HTML worth turning into Markdown: structure or emphasis that plain text would lose (code
// copied from an editor comes as colored spans and lines, and is left to plain text)
const RICH =
  /<(h[1-6]|ul|ol|table|blockquote|pre|strong|b|em|i|del|s|img)\b|<a\s[^>]*href=|font-weight:\s*(bold|[6-9]00)|font-style:\s*italic/i;

/**
 * looksRich
 *
 * Args:    html: the clipboard's HTML
 * Returns: whether it holds structure or emphasis that plain text would lose (code copied from an
 *          editor, coloured spans and lines, is left to plain text)
 * Purpose: only such HTML is turned into Markdown
 */
export function looksRich(html: string): boolean {
  return RICH.test(html);
}

// A style property of an element, as written in its style attribute
function style(node: HTMLElement, name: string): string {
  const found = new RegExp(`${name}\\s*:\\s*([^;]+)`, 'i').exec(node.getAttribute('style') ?? '');
  return found?.[1]?.trim().toLowerCase() ?? '';
}

function isBold(node: HTMLElement): boolean {
  const weight = style(node, 'font-weight');
  return weight === 'bold' || weight === 'bolder' || Number(weight) >= 600;
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
  strongDelimiter: '**',
  hr: '---',
});

turndown.remove(['script', 'style', 'meta', 'title', 'head', 'noscript']);

// Google Docs wraps all it copies in <b style="font-weight:normal">: not bold
turndown.addRule('notBold', {
  filter: (node) =>
    (node.nodeName === 'B' || node.nodeName === 'STRONG') &&
    /^(normal|[1-5]00)$/.test(style(node, 'font-weight')),
  replacement: (content) => content,
});

// Google Docs and Word mark emphasis with styles on spans
turndown.addRule('styledSpan', {
  filter: (node) =>
    node.nodeName === 'SPAN' &&
    (isBold(node) ||
      style(node, 'font-style') === 'italic' ||
      style(node, 'text-decoration').includes('line-through')),
  replacement: (content, element) => {
    const text = content.trim();
    if (text === '') {
      return content;
    }
    let marked = text;
    if (style(element, 'text-decoration').includes('line-through')) {
      marked = `~~${marked}~~`;
    }
    if (style(element, 'font-style') === 'italic') {
      marked = `*${marked}*`;
    }
    if (isBold(element)) {
      marked = `**${marked}**`;
    }
    // The spaces around stay outside the marks
    return content.replace(text, marked);
  },
});

turndown.addRule('strikethrough', {
  filter: ['del', 's'],
  replacement: (content) => (content.trim() === '' ? content : `~~${content}~~`),
});

// A list item's checkbox (GitHub task lists): "- [x] "
turndown.addRule('taskBox', {
  filter: (node) =>
    node.nodeName === 'INPUT' && (node as HTMLInputElement).getAttribute('type') === 'checkbox',
  replacement: (_content, node) =>
    (node as HTMLInputElement).hasAttribute('checked') ? '[x] ' : '[ ] ',
});

// Images on the web only: a file of the computer or data in the page cannot be shown
turndown.addRule('webImage', {
  filter: 'img',
  replacement: (_content, node) => {
    const element = node as HTMLImageElement;
    const src = element.getAttribute('src') ?? '';
    const alt = (element.getAttribute('alt') ?? '').replace(/[[\]]/g, '');
    return /^https?:\/\//i.test(src) ? `![${alt}](${src})` : '';
  },
});

// Links that go somewhere: a script or an anchor of the page copied keeps its text alone
turndown.addRule('safeLink', {
  filter: (node) => node.nodeName === 'A',
  replacement: (content, node) => {
    const href = (node as HTMLAnchorElement).getAttribute('href') ?? '';
    const text = content.trim();
    if (!/^(https?:|mailto:)/i.test(href) || text === '') {
      return content;
    }
    return `[${text.replace(/[[\]]/g, '\\$&')}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
  },
});

// Tables, with a header row or not (as spreadsheets copy them): a Markdown table, its cells on
// one line each
turndown.addRule('table', {
  filter: 'table',
  replacement: (_content, node) => {
    const rows = Array.from(node.getElementsByTagName('tr')).map((row) =>
      Array.from(row.childNodes)
        .filter((cell): cell is HTMLElement => cell.nodeName === 'TH' || cell.nodeName === 'TD')
        .map((cell) => turndown.turndown(cell.innerHTML).replace(/\n+/g, ' ').trim()),
    );
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (width === 0) {
      return '';
    }
    const full = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));
    const [header = [], ...body] = full;
    const grid: Grid = { header, align: header.map(() => null), rows: body };
    return `\n\n${toMarkdown(grid)}\n\n`;
  },
});

/**
 * htmlToMarkdown
 *
 * Args:    html: the clipboard's HTML
 * Returns: its Markdown: headings, lists, emphasis, safe links, web images and tables kept, Word's
 *          and Google Docs' own marks read or dropped
 * Purpose: formatted text pasted keeps its form
 */
export function htmlToMarkdown(html: string): string {
  // Word's own tags, and the "StartFragment" comments of the clipboard
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?o:p>/gi, '')
    .replace(/<\/?(w|m|v):[^>]*>/gi, '');
  return (
    turndown
      .turndown(cleaned)
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+$/gm, '')
      // "-   item" as the editor writes it: "- item", a task's box followed by one space
      .replace(/^(\s*(?:[-*+]|\d+\.)) {2,}/gm, '$1 ')
      .replace(/^(\s*[-*+] \[[ x]\]) {2,}/gm, '$1 ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * tsvToMarkdown
 *
 * Args:    text: the clipboard's plain text
 * Returns: a Markdown table when it is lines of tab-separated cells, as many on each line (the
 *          first line the header); null otherwise
 * Purpose: cells copied from a spreadsheet become a table
 */
export function tsvToMarkdown(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length < 2 || !lines.every((line) => line.includes('\t'))) {
    return null;
  }
  const rows = lines.map((line) => line.split('\t').map((cell) => cell.trim()));
  const width = rows[0]?.length ?? 0;
  if (width < 2 || !rows.every((row) => row.length === width)) {
    return null;
  }
  const [header = [], ...body] = rows;
  return toMarkdown({ header, align: header.map(() => null), rows: body });
}
