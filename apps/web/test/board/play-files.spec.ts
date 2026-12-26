// @vitest-environment jsdom
// The files a screen is downloaded as (docs/specs/one-simple-app.md, item 18): a ZIP and a PDF read back
// here by their own formats, and the page that plays run in a document of its own.
import { inflateSync, deflateSync } from 'node:zlib';
import { crc32, pdfOf, playPage, zipOf, type PageLink } from '../../src/board/play-files.js';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe('zipOf', () => {
  it('sums as every ZIP does', () => {
    expect(crc32(text('123456789'))).toBe(0xcb_f4_39_26);
  });

  it('stores its files, each found through the directory', () => {
    const files = [
      { name: 'home.png', bytes: text('first') },
      { name: 'écran.png', bytes: text('the second') },
    ];
    const zip = zipOf(files);
    const view = new DataView(zip.buffer);
    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06_05_4b_50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    let at = view.getUint32(end + 16, true);

    for (const { name, bytes } of files) {
      expect(view.getUint32(at, true)).toBe(0x02_01_4b_50);
      expect(view.getUint32(at + 16, true)).toBe(crc32(bytes));
      expect(view.getUint32(at + 24, true)).toBe(bytes.length);
      const called = view.getUint16(at + 28, true);
      expect(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + called))).toBe(name);
      const head = view.getUint32(at + 42, true);
      expect(view.getUint32(head, true)).toBe(0x04_03_4b_50);
      const from = head + 30 + view.getUint16(head + 26, true);
      expect([...zip.subarray(from, from + bytes.length)]).toEqual([...bytes]);
      at += 46 + called;
    }

    expect(at).toBe(end);
  });
});

describe('pdfOf', () => {
  it('is one page of the size said, holding the picture', () => {
    const colours = Uint8Array.from({ length: 2 * 3 * 3 }, (_, i) => i);
    const pdf = pdfOf(390, 844, { width: 2, height: 3, packed: deflateSync(colours) });
    const read = new TextDecoder('latin1').decode(pdf);
    expect(read.startsWith('%PDF-1.4')).toBe(true);
    expect(read).toContain('/MediaBox [0 0 292.5 633]');
    expect(read).toContain('/Width 2 /Height 3');
    const start = Number(/startxref\n(\d+)/.exec(read)?.[1]);
    expect(read.slice(start, start + 4)).toBe('xref');
    // Every object lies where the table says
    [...read.matchAll(/(\d{10}) 00000 n/g)].forEach(([, at], i) => {
      expect(read.slice(Number(at), Number(at) + 7)).toBe(`${String(i + 1)} 0 obj`);
    });
    const from = read.lastIndexOf('stream\n', read.lastIndexOf('endstream') - 1) + 7;
    const length = Number(/\/FlateDecode \/Length (\d+)/.exec(read)?.[1]);
    expect([...inflateSync(pdf.subarray(from, from + length))]).toEqual([...colours]);
  });
});

describe('playPage', () => {
  const link = (more: Partial<PageLink>): PageLink => ({
    x: 0.1,
    y: 0.2,
    width: 0.5,
    height: 0.1,
    event: 'press',
    action: 'screen',
    transition: 'instant',
    duration: 0,
    ...more,
  });
  const screen = (name: string, links: PageLink[], height = 800) => ({
    name,
    width: 400,
    height,
    corners: '20px',
    picture: 'data:image/png;base64,AAAA',
    links,
  });
  const screens = new Map([
    [
      '#1',
      screen('Home </script>', [
        link({ target: '#2' }),
        link({ target: '#3', action: 'overlay' }),
        link({ target: '#9' }),
      ]),
    ],
    ['#2', screen('Second', [link({ action: 'back' })])],
    ['#3', screen('Sheet', [link({ action: 'close' })], 300)],
  ]);

  // The page's body and script run in this document
  function open(): void {
    const page = playPage('#1', screens);
    const script = /<script>([\s\S]*)<\/script>\n<\/body>/.exec(page)?.[1] ?? '';
    document.body.innerHTML = '<div id="stage"></div>';
    // What the page hears, no longer once the test ends: the window is the next file's too
    const ends = new AbortController();
    onTestFinished(() => {
      ends.abort();
      document.body.replaceChildren();
    });
    const hear = (event: string, heard: EventListener): void => {
      window.addEventListener(event, heard, { signal: ends.signal });
    };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    new Function('addEventListener', script)(hear);
  }

  const shown = (): string[] =>
    [...document.querySelectorAll<HTMLElement>('.pane')].map(
      (pane) => pane.dataset['screen'] ?? '',
    );
  const press = async (name: string): Promise<void> => {
    const pane = [...document.querySelectorAll('.pane')].at(-1);
    pane?.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.click();
    await Promise.resolve();
    await Promise.resolve();
  };

  it('needs nothing from anywhere, and no name ends its script', () => {
    const page = playPage('#1', screens);
    expect(page).not.toMatch(/(?:src|href)="|https?:/);
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(page).toContain('<title>Home &lt;/script&gt;</title>');
  });

  it('goes from screen to screen, and back', async () => {
    open();
    await Promise.resolve();
    expect(shown()).toEqual(['Home </script>']);
    // The link to a screen the page has not is left out
    expect(document.querySelectorAll('.pane button')).toHaveLength(2);
    await press('Second');
    expect(shown()).toEqual(['Second']);
    await press('Back');
    expect(shown()).toEqual(['Home </script>']);
  });

  it('opens a sheet over the screen, at its bottom, and closes it', async () => {
    open();
    await press('Sheet');
    expect(shown()).toEqual(['Home </script>', 'Sheet']);
    expect(document.querySelector<HTMLElement>('.over .pane')?.style.top).toBe('500px');
    await press('Close');
    expect(shown()).toEqual(['Home </script>']);
  });
});
