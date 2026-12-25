// The files a screen is downloaded as (docs/specs/one-simple-app.md, item 18), written by hand as each
// is short: a ZIP that stores its files as they are (pictures are already packed), a PDF of one page
// that holds one picture, and a page that plays the screens by itself, with nothing to fetch. Apart from
// the board and the DOM, so they are unit tested; screen-files.ts makes the pictures and hands them here.
import type { PlayEvent, Transition } from './play.js';

/** A file of a ZIP: its name, and what it holds. */
export interface PackedFile {
  name: string;
  bytes: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;

  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? (value >>> 1) ^ 0xed_b8_83_20 : value >>> 1;
  }

  return value >>> 0;
});

/**
 * crc32
 *
 * Args:    bytes: a file's
 * Returns: the sum a ZIP keeps of it
 */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xff_ff_ff_ff;

  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }

  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** Parts put end to end. */
function joined(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;

  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }

  return whole;
}

// Numbers in the order a ZIP writes them, low byte first: [value, bytes]
function numbers(...values: readonly (readonly [number, 2 | 4])[]): Uint8Array {
  const bytes = new Uint8Array(values.reduce((length, [, size]) => length + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;

  for (const [value, size] of values) {
    if (size === 2) {
      view.setUint16(at, value, true);
    } else {
      view.setUint32(at, value, true);
    }

    at += size;
  }

  return bytes;
}

// The 1st of January 1980, the first day a ZIP knows: the same pictures give the same file
const ZIP_DATE = 0x21;
// Names in UTF-8
const ZIP_FLAGS = 0x08_00;

/**
 * zipOf
 *
 * Args:    files: their names, each once, and what they hold
 * Returns: the ZIP that stores them
 */
export function zipOf(files: readonly PackedFile[]): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;

  for (const { name, bytes } of files) {
    const called = text.encode(name);
    // What the file's head and its line in the directory both say
    const said = numbers(
      [20, 2],
      [ZIP_FLAGS, 2],
      [0, 2],
      [0, 2],
      [ZIP_DATE, 2],
      [crc32(bytes), 4],
      [bytes.length, 4],
      [bytes.length, 4],
      [called.length, 2],
      [0, 2],
    );
    const head = joined([numbers([0x04_03_4b_50, 4]), said, called]);
    directory.push(
      numbers([0x02_01_4b_50, 4], [20, 2]),
      said,
      numbers([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]),
      called,
    );
    parts.push(head, bytes);
    at += head.length + bytes.length;
  }

  const listed = joined(directory);
  const end = numbers(
    [0x06_05_4b_50, 4],
    [0, 2],
    [0, 2],
    [files.length, 2],
    [files.length, 2],
    [listed.length, 4],
    [at, 4],
    [0, 2],
  );

  return joined([...parts, listed, end]);
}

// A PDF counts in points, 72 an inch, where a screen's pixel is a 96th
const POINTS_A_PIXEL = 0.75;

/**
 * pdfOf
 *
 * Args:    width, height: the page's, in CSS pixels; picture: the picture that fills it, its size in its
 *          own pixels and its colours, three bytes a pixel, packed by zlib ("deflate")
 * Returns: the PDF of that page
 */
export function pdfOf(
  width: number,
  height: number,
  picture: { width: number; height: number; packed: Uint8Array },
): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const w = String(width * POINTS_A_PIXEL);
  const h = String(height * POINTS_A_PIXEL);
  const drawn = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
  const objects: Uint8Array[][] = [
    [text.encode('<< /Type /Catalog /Pages 2 0 R >>')],
    [text.encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')],
    [
      text.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents 4 0 R ` +
          '/Resources << /XObject << /P 5 0 R >> >> >>',
      ),
    ],
    [text.encode(`<< /Length ${String(drawn.length)} >>\nstream\n${drawn}\nendstream`)],
    [
      text.encode(
        `<< /Type /XObject /Subtype /Image /Width ${String(picture.width)} ` +
          `/Height ${String(picture.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
          `/Filter /FlateDecode /Length ${String(picture.packed.length)} >>\nstream\n`,
      ),
      picture.packed,
      text.encode('\nendstream'),
    ],
  ];
  const parts: Uint8Array[] = [text.encode('%PDF-1.4\n')];
  let at = parts[0]?.length ?? 0;
  const places: string[] = [];

  for (const [index, object] of objects.entries()) {
    const whole = joined([
      text.encode(`${String(index + 1)} 0 obj\n`),
      ...object,
      text.encode('\nendobj\n'),
    ]);
    places.push(`${String(at).padStart(10, '0')} 00000 n \n`);
    parts.push(whole);
    at += whole.length;
  }

  const count = String(objects.length + 1);
  parts.push(
    text.encode(
      `xref\n0 ${count}\n0000000000 65535 f \n${places.join('')}` +
        `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${String(at)}\n%%EOF\n`,
    ),
  );

  return joined(parts);
}

/**
 * PageLink
 *
 * Usage:  a link of a screen in the page that plays: its place in shares of the screen's sides, what it
 *         does, on what, and the screen it leads to by its key.
 */
export interface PageLink {
  x: number;
  y: number;
  width: number;
  height: number;
  event: PlayEvent;
  action: 'screen' | 'overlay' | 'close' | 'back';
  target?: string | undefined;
  transition: Transition;
  duration: number;
}

/**
 * PageScreen
 *
 * Usage:  a screen of the page that plays: its name, its size in CSS pixels, its picture as a `data:`
 *         address and its links, the topmost last.
 */
export interface PageScreen {
  name: string;
  width: number;
  height: number;
  /** Its corners' radii, as CSS writes them. */
  corners: string;
  picture: string;
  links: readonly PageLink[];
}

// What the page does, in plain script: the screen shown fills the window; `past` is what Back goes to,
// `over` the frames opened over the screen. The rules are PlaySession's and overlayPlace's (play.ts)
const PAGE_SCRIPT = String.raw`
const stage = document.getElementById('stage');
const FROM = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
let at = D.start, over = [], past = [];

function fit() {
  const s = D.screens[at], k = Math.min(innerWidth / s.width, innerHeight / s.height, 2);
  stage.style.width = s.width + 'px';
  stage.style.height = s.height + 'px';
  stage.style.transform = 'translate(-50%,-50%) scale(' + k + ')';
}

function pane(key) {
  const s = D.screens[key], el = document.createElement('div'), img = document.createElement('img');
  el.className = 'pane';
  el.dataset.screen = s.name;
  el.style.width = s.width + 'px';
  el.style.height = s.height + 'px';
  img.src = s.picture;
  img.alt = s.name;
  img.draggable = false;
  el.append(img);
  for (const l of s.links) {
    const b = document.createElement('button');
    b.setAttribute('aria-label', l.target ? D.screens[l.target].name : l.action === 'back' ? 'Back' : 'Close');
    b.style.cssText = 'left:' + l.x * 100 + '%;top:' + l.y * 100 + '%;width:' + l.width * 100 + '%;height:' + l.height * 100 + '%';
    b.addEventListener(l.event === 'hover' ? 'pointerenter' : 'click', (e) => { e.stopPropagation(); take(l); });
    el.append(b);
  }
  el.addEventListener('click', () => {
    el.classList.add('told');
    setTimeout(() => el.classList.remove('told'), 700);
  });
  return el;
}

function laid(key) {
  const s = D.screens[at], o = D.screens[key], el = document.createElement('div'), p = pane(key);
  const sheet = o.width >= s.width * 0.9 && o.height < s.height;
  el.className = 'over';
  el.style.borderRadius = s.corners;
  p.style.left = (s.width - o.width) / 2 + 'px';
  p.style.top = (sheet ? s.height - o.height : (s.height - o.height) / 2) + 'px';
  el.append(p);
  el.addEventListener('click', (e) => { if (e.target === el) take({ action: 'close' }); });
  return el;
}

function whole() {
  const el = document.createElement('div');
  el.className = 'whole';
  el.append(pane(at), ...over.map(laid));
  return el;
}

// An element come from a side, or gone to it; at once when it is not to move
function move(el, transition, ms, gone, other) {
  const side = FROM[transition];
  if (!ms || (!side && transition !== 'fade')) return Promise.resolve();
  const way = other ? -100 : 100;
  const away = side ? { transform: 'translate(' + side[0] * way + '%,' + side[1] * way + '%)' } : { opacity: 0 };
  const here = side ? { transform: 'none' } : { opacity: 1 };
  return el.animate(gone ? [here, away] : [away, here], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished;
}

function change(l) {
  const old = [...stage.children], next = whole();
  fit();
  stage.append(next);
  for (const el of old) {
    el.style.pointerEvents = 'none';
    if (FROM[l.transition]) move(el, l.transition, l.duration, true, true);
  }
  move(next, l.transition, l.duration).then(() => old.forEach((el) => el.remove()));
}

function shut(l) {
  const el = stage.lastElementChild.querySelector(':scope > .over:last-child');
  over.pop();
  if (!el) return;
  el.style.pointerEvents = 'none';
  move(el.firstElementChild, l.transition, l.duration, true).then(() => el.remove());
}

function take(l) {
  if (l.action === 'screen' && (l.target !== at || over.length)) {
    past.push(at); at = l.target; over = []; change(l);
  } else if (l.action === 'overlay' && l.target !== at && !over.includes(l.target)) {
    over.push(l.target);
    const el = laid(l.target);
    stage.lastElementChild.append(el);
    move(el.firstElementChild, l.transition, l.duration);
  } else if ((l.action === 'close' || l.action === 'back') && over.length) {
    shut(l);
  } else if (l.action === 'back' && past.length) {
    at = past.pop(); change(l);
  }
}

addEventListener('resize', fit);
addEventListener('keydown', (e) => { if (e.key === 'Backspace' || e.key === 'Escape') take({ action: 'back' }); });
change({});
`;

const PAGE_STYLE =
  'html,body{height:100%;margin:0;overflow:hidden;background:#e9ebee;touch-action:manipulation}' +
  '#stage{position:absolute;left:50%;top:50%;overflow:hidden}' +
  '.whole,.over{position:absolute;inset:0}.over{background:rgba(0,0,0,.45)}' +
  '.pane{position:absolute;left:0;top:0}.pane img{display:block;width:100%;height:100%;user-select:none}' +
  '.pane button{position:absolute;padding:0;border:0;background:none;cursor:pointer}' +
  '.told button{background:rgba(56,132,255,.28);outline:1.5px solid rgba(56,132,255,.9)}';

const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/**
 * playPage
 *
 * Args:    start: the key of the screen it opens on; screens: that one and all it leads to, by key
 * Returns: the page, one HTML file that plays them with no network; a link to a screen left out does
 *          nothing and is left out too
 */
export function playPage(start: string, screens: ReadonlyMap<string, PageScreen>): string {
  const held = Object.fromEntries(
    [...screens].map(([key, screen]) => [
      key,
      {
        ...screen,
        links: screen.links.filter(({ target }) => target === undefined || screens.has(target)),
      },
    ]),
  );
  // No "<" left in the script: a screen named "</script>" would end it
  const data = JSON.stringify({ start, screens: held }).replace(/</g, '\\u003c');
  const title = (screens.get(start)?.name ?? '').replace(/[&<>"]/g, (one) => ESCAPED[one] ?? one);

  return (
    '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    `<title>${title}</title>\n<style>${PAGE_STYLE}</style>\n</head>\n<body>\n<div id="stage"></div>\n` +
    `<script>\nconst D = ${data};\n${PAGE_SCRIPT}</script>\n</body>\n</html>\n`
  );
}
