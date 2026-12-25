// A screen downloaded (docs/specs/one-simple-app.md, items 18 and 19), fetched at the first menu opened:
// the pictures drawn aside by the board's own renderer until all they hold is there, then the file made
// of them (play-files.ts) and given to the browser, or written where the desktop app's person says.
// Nothing is sent anywhere.
import { fetchProject } from '../api/project.js';
import { frameCorners } from './clips.js';
import { DEFAULT_DURATION, type Linked, type PlayEvent } from './play.js';
import {
  pdfOf,
  playPage,
  zipOf,
  type PackedFile,
  type PageLink,
  type PageScreen as PlayedScreen,
} from './play-files.js';
import { round, type Shot } from './play-stage.js';
import type { PageScreen, ScreenList } from './screen-list.js';
import { fileName } from './screens.js';

/** What a screen is downloaded as. */
export type FileKind = 'png' | 'png2' | 'pdf' | 'html' | 'zip';

/** How sharp the pictures inside a file are: twice the screen's pixels. */
const SHARP = 2;
// How long a picture's contents are waited for, and how often it is drawn again meanwhile, in ms
const WAIT_MS = 15_000;
const EVERY_MS = 80;

const ENDINGS: Record<FileKind, { ending: string; type: string }> = {
  png: { ending: 'png', type: 'image/png' },
  png2: { ending: 'png', type: 'image/png' },
  pdf: { ending: 'pdf', type: 'application/pdf' },
  html: { ending: 'html', type: 'text/html' },
  zip: { ending: 'zip', type: 'application/zip' },
};

const waited = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });

// A screen as it is drawn, that many pixels a board unit, once all it holds is there: its bricks, its
// fonts, its pictures and its icons; as it is after WAIT_MS, as a picture may have been lost
async function drawn(
  list: ScreenList,
  key: string,
  scale: number,
): Promise<NonNullable<ReturnType<ScreenList['play']['drawing']>>> {
  list.board.closeText();
  await list.board.fonts();
  const until = performance.now() + WAIT_MS;

  for (;;) {
    const shot = list.play.drawing(key, scale);

    if (shot && (shot.settled || performance.now() > until)) {
      const fields = list.board.fieldsOf(key);
      round(shot.canvas, fields ? frameCorners(fields) : [], scale);
      return shot;
    }

    if (performance.now() > until) {
      throw new Error('The screen could not be drawn');
    }

    await waited(EVERY_MS);
  }
}

const pngOf = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('The picture could not be made'));
      }
    }, 'image/png');
  });

/**
 * pictureOf
 *
 * Args:    list: the page's screens; key: one's; scale: its pixels a board unit
 * Returns: its picture, a PNG
 */
export async function pictureOf(list: ScreenList, key: string, scale: number): Promise<Blob> {
  return pngOf((await drawn(list, key, scale)).canvas);
}

// The PDF of a screen: a page has no see-through corners, so they are white
async function printed(list: ScreenList, key: string): Promise<Uint8Array<ArrayBuffer>> {
  const { canvas, box } = await drawn(list, key, SHARP);
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('The picture could not be read');
  }

  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const colours = new Uint8Array((data.length / 4) * 3);

  for (let from = 0, to = 0; from < data.length; from += 4, to += 3) {
    colours[to] = data[from] ?? 0;
    colours[to + 1] = data[from + 1] ?? 0;
    colours[to + 2] = data[from + 2] ?? 0;
  }

  const packed = new Uint8Array(
    await new Response(
      new Blob([colours]).stream().pipeThrough(new CompressionStream('deflate')),
    ).arrayBuffer(),
  );

  return pdfOf(box.maxX - box.minX, box.maxY - box.minY, {
    width: canvas.width,
    height: canvas.height,
    packed,
  });
}

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(new Error('The picture could not be read'));
    };
    reader.readAsDataURL(blob);
  });

// The links of a screen a page carries, each where it is seen, in shares of the screen's sides
function linksOf(list: ScreenList, { box, press, hover }: Shot & { box: PageScreen['box'] }) {
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  const of = (linked: readonly Linked[], event: PlayEvent): PageLink[] =>
    linked.flatMap(({ key, box: at }) => {
      const link = list.play.currentLinks.at(key)?.[event];
      const minX = Math.max(at.minX, box.minX);
      const minY = Math.max(at.minY, box.minY);
      const maxX = Math.min(at.maxX, box.maxX);
      const maxY = Math.min(at.maxY, box.maxY);

      if (
        !link ||
        link.action === 'variant' ||
        link.action === 'page' ||
        minX >= maxX ||
        minY >= maxY
      ) {
        return [];
      }

      return [
        {
          x: (minX - box.minX) / width,
          y: (minY - box.minY) / height,
          width: (maxX - minX) / width,
          height: (maxY - minY) / height,
          event,
          action: link.action,
          target: link.target === undefined ? undefined : `#${String(link.target)}`,
          transition: link.transition ?? 'instant',
          duration: link.duration ?? DEFAULT_DURATION,
        },
      ];
    });

  return [...of(hover, 'hover'), ...of(press, 'press')];
}

// The page that plays: the screen, and all it leads to, one after the other
async function played(list: ScreenList, start: string): Promise<string> {
  const screens = new Map<string, PlayedScreen>();
  const waiting = [start];

  for (let key = waiting.shift(); key !== undefined; key = waiting.shift()) {
    if (screens.has(key)) {
      continue;
    }

    const shot = await drawn(list, key, SHARP);
    const links = linksOf(list, shot);
    const fields = list.board.fieldsOf(key);
    screens.set(key, {
      name: list.play.nameOf(key),
      width: shot.box.maxX - shot.box.minX,
      height: shot.box.maxY - shot.box.minY,
      corners: (fields ? frameCorners(fields) : [])
        .map((radius) => `${String(radius)}px`)
        .join(' '),
      picture: await dataUrl(await pngOf(shot.canvas)),
      links,
    });
    waiting.push(...links.flatMap(({ target }) => (target === undefined ? [] : [target])));
  }

  return playPage(start, screens);
}

// Every screen of the page, sharp, once the page is whole
async function everyScreen(list: ScreenList): Promise<Uint8Array<ArrayBuffer>> {
  const until = performance.now() + WAIT_MS;

  while (!list.board.pageLoaded() && performance.now() < until) {
    await waited(EVERY_MS);
  }

  const taken = new Set<string>();
  const files: PackedFile[] = [];

  for (const { key, name } of list.all) {
    const picture = await pictureOf(list, key, SHARP);
    files.push({
      name: `${fileName(name, taken)}.png`,
      bytes: new Uint8Array(await picture.arrayBuffer()),
    });
  }

  return zipOf(files);
}

async function contentOf(
  list: ScreenList,
  key: string,
  kind: FileKind,
): Promise<Blob | Uint8Array<ArrayBuffer> | string> {
  switch (kind) {
    case 'png':
      return pictureOf(list, key, 1);
    case 'png2':
      return pictureOf(list, key, SHARP);
    case 'pdf':
      return printed(list, key);
    case 'html':
      return played(list, key);
    case 'zip':
      return everyScreen(list);
  }
}

// The system's own "Save as", which the desktop app's window has without any permission of the app's
type SavePicker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;

/**
 * download
 *
 * Args:    list: the page's screens; screen: the one its menu is on; kind: what to make
 * Returns: once the file is given: to the browser's downloads, or in the desktop app where the person
 *          says, asked first since the system's dialog only opens on a press just made; false when they
 *          say nowhere
 */
export async function download(
  list: ScreenList,
  screen: Pick<PageScreen, 'key' | 'name'>,
  kind: FileKind,
): Promise<boolean> {
  const { ending, type } = ENDINGS[kind];
  const page = list.board.pages().find(({ id }) => id === list.board.page().id);
  const base = fileName(kind === 'zip' ? (page?.title ?? 'screens') : screen.name);
  const name = `${base}${kind === 'png2' ? '@2x' : ''}.${ending}`;
  const picker = (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  let file: FileSystemFileHandle | undefined;

  if (picker && (await fetchProject()).desktop) {
    try {
      file = await picker({ suggestedName: name });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return false;
      }
      // No dialog to be had: to the downloads, as in a browser
    }
  }

  const blob = new Blob([await contentOf(list, screen.key, kind)], { type });

  if (file) {
    const writing = await file.createWritable();
    await writing.write(blob);
    await writing.close();
    return true;
  }

  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Once the browser has read it
  window.setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 60_000);
  return true;
}

/**
 * copyPicture
 *
 * Args:    list: the page's screens; key: one's
 * Returns: once its sharp picture is on the clipboard. Given as a promise, so that the press that asked
 *          for it is still what allows it
 */
export async function copyPicture(list: ScreenList, key: string): Promise<void> {
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': pictureOf(list, key, SHARP) }),
  ]);
}
