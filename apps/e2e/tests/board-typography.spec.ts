// The texts' families, weights and line heights (docs/specs/typography.md), on the end-to-end board,
// left of its bricks where it is empty:
// - criterion 2: each family, weight and slope drawn the same by the browser and by the GPU at the
//   same zoom, between the two thresholds of the switch, where either draws them: the same edges
//   and height, and as dark as the GPU's small texts are;
// - the browser measures each face as the shared fixture says, which the server is held to as well;
// - every face with a whole alphabet on the screen, so the glyphs fill several pages of the atlas:
//   still the same in both;
// - a text shows as soon as its own face is loaded, whatever the others do, in HTML and on the GPU,
//   no width being given to save until they all are; and the console stays clean;
// - the inspector's Text section sets them, the box following, and a reload keeps them.
import { readFileSync } from 'node:fs';
import { FONT_FAMILIES, fontOf } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { expect, test, type Page } from '@playwright/test';
import { pixelsOf, viewAt, zoomTo } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { brick, create, emptyCorner, fieldsOn, onScreen, remove } from '../support/test-bricks.js';

// Between 7 and 8 px for size S (htmlMode): the mode there is the one the zoom comes from
const SWITCH_PERCENT = 62;

const WIDTH = 240;
const HEIGHT = 72;

// A white card without a border: its ink is its text's alone
const card = (x: number, y: number, text: string, fields: Partial<BrickFields>): BrickFields => ({
  ...brick(x, y, WIDTH, HEIGHT, text),
  fill: 0,
  border: 0,
  ...fields,
});

interface Ink {
  // How dark it is in all, the first and last columns it marks, and the middle of its rows
  total: number;
  left: number;
  right: number;
  middle: number;
}

// The cards' texts on the screen, between the switch's two thresholds, read from one screenshot
async function inksAt(page: Page, cards: BrickFields[], mode: string): Promise<Ink[]> {
  const { view, size } = await zoomTo(page, SWITCH_PERCENT);
  await expect.poll(async () => (await readStats(page)).textsMode).toBe(mode);
  const corner = onScreen(
    { view, size },
    Math.min(...cards.map(({ x }) => x)),
    Math.min(...cards.map(({ y }) => y)),
  );
  const end = onScreen(
    { view, size },
    Math.max(...cards.map(({ x, width }) => x + width)),
    Math.max(...cards.map(({ y, height }) => y + height)),
  );
  const clip = {
    x: Math.round(corner.x),
    y: Math.round(corner.y),
    width: Math.round(end.x - corner.x),
    height: Math.round(end.y - corner.y),
  };
  const pixel = await pixelsOf(page, clip);

  return cards.map((brickAt) => {
    const at = onScreen({ view, size }, brickAt.x, brickAt.y);
    const ink: Ink = { total: 0, left: Infinity, right: -Infinity, middle: 0 };
    const [fromX, fromY] = [Math.round(at.x - clip.x) + 4, Math.round(at.y - clip.y) + 4];

    for (let y = 0; y < Math.floor(brickAt.height * view.scale) - 8; y += 1) {
      for (let x = 0; x < Math.floor(brickAt.width * view.scale) - 8; x += 1) {
        const [red = 0, green = 0, blue = 0] = pixel(fromX + x, fromY + y);
        const dark = (765 - red - green - blue) / 765;
        ink.total += dark;
        ink.middle += dark * y;

        if (dark > 0.25) {
          ink.left = Math.min(ink.left, x);
          ink.right = Math.max(ink.right, x);
        }
      }
    }

    ink.middle /= Math.max(ink.total, 1e-6);
    return ink;
  });
}

// How much darker the GPU may draw a family at the switch: it keeps thin stems seen when small
// (board-glyphs.ts). Measured from 7 to 24 px: up to 21 % for Inter and the mono, as before the other
// families; up to 17 % for the serif and 21 % for the hand, whose fields are thinned (thinningOf)
const DARKER = [0.24, 0.2, 0.24, 0.24];

// The same text in both: its edges within 2 px, its height within 1, its ink within its family's
function expectSame(cards: BrickFields[], html: Ink[], gpu: Ink[]): void {
  for (const [i, { text, font = 0 }] of cards.entries()) {
    const [browser, drawn] = [html[i], gpu[i]];

    if (!browser || !drawn) {
      throw new Error('No ink');
    }

    expect(browser.total, `${text}: shown`).toBeGreaterThan(20);
    expect(Math.abs(drawn.left - browser.left), `${text}: left`).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn.right - browser.right), `${text}: right`).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn.middle - browser.middle), `${text}: down`).toBeLessThan(1);
    expect(drawn.total / browser.total, `${text}: ink`).toBeGreaterThan(0.95);
    expect(drawn.total / browser.total, `${text}: ink`).toBeLessThan(1 + (DARKER[font & 3] ?? 0));
  }
}

for (const [i, family] of FONT_FAMILIES.entries()) {
  test(`draws ${family} the same in HTML and on the GPU at the switch`, async ({ page }) => {
    const corner = await emptyCorner();
    const made = [0, 1, 2, 3].map((weight) =>
      card(corner.x, corner.y + weight * (HEIGHT + 10), `${family} ${String(weight)} Service Hxg`, {
        font: fontOf(i, weight),
      }),
    );
    made.push(
      card(corner.x + WIDTH + 10, corner.y, `_${family} italique_`, {
        font: fontOf(i, 0),
        rich: true,
      }),
      card(corner.x + WIDTH + 10, corner.y + HEIGHT + 10, `**_${family} gras_**`, {
        font: fontOf(i, 0),
        rich: true,
      }),
      card(corner.x + WIDTH + 10, corner.y + 2 * (HEIGHT + 10), `${family}\ndeux lignes`, {
        font: fontOf(i, 0),
        lineHeight: 110,
      }),
    );
    const ids = await create(page, made);

    try {
      await viewAt(page, corner.x + WIDTH, corner.y + 160);
      const html = await inksAt(page, made, 'html');
      await zoomTo(page, 40);
      expectSame(made, html, await inksAt(page, made, 'gpu'));
    } finally {
      await remove(page, [...ids.values()]);
    }
  });
}

test('draws every face from the several pages of the atlas', async ({ page }) => {
  const corner = await emptyCorner();
  // Some 90 characters in the 20 faces: 1 800 glyphs, where a page holds about 700
  const letters =
    'abcdefghijklm nopqrstuvwxyz ABCDEFGHIJKLM NOPQRSTUVWXYZ 0123456789 àâäçéèêëîïôöùûüÿ ÀÂÇÉÈÊËÎÏÔÙÛ';
  const styles = [
    ...[0, 1, 2, 3].map((weight) => ({ weight, mark: '' })),
    { weight: 0, mark: '_' },
    { weight: 3, mark: '_' },
  ];
  // Each a text of its own, for its id to be found
  const made = [0, 1, 2, 3].flatMap((family) =>
    styles.map(({ weight, mark }, row) =>
      card(
        corner.x + family * (WIDTH + 10),
        corner.y + row * (HEIGHT + 60),
        `${mark}${String(family)}${String(weight)} ${letters}${mark}`,
        { font: fontOf(family, weight), rich: true, height: HEIGHT + 50 },
      ),
    ),
  );
  const ids = await create(page, made);

  try {
    await viewAt(page, corner.x + 2 * (WIDTH + 10), corner.y + 3 * (HEIGHT + 60));
    const html = await inksAt(page, made, 'html');
    await zoomTo(page, 40);
    expectSame(made, html, await inksAt(page, made, 'gpu'));
  } finally {
    await remove(page, [...ids.values()]);
  }
});

test('shows a text once its own face is loaded, and saves no width before all are', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const made = [
    card(corner.x, corner.y, 'Already here Hxg', { font: fontOf(0, 0) }),
    card(corner.x, corner.y + HEIGHT + 10, 'On its way Hxg', { font: fontOf(1, 0) }),
  ];
  const ids = await create(page, made);
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') {
      warnings.push(message.text());
    }
  });
  // The serif held on its way, and only it
  let arrive: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route(/source-serif-4-latin-400-normal.*\.woff2/u, async (route) => {
    await held;
    await route.continue();
  });
  // Whether the page gives the widths bricks are sized by, then saved
  const measures = (): Promise<boolean> =>
    page.evaluate(
      () =>
        (window as unknown as { __board?: { measure: () => unknown } }).__board?.measure() !==
        undefined,
    );

  try {
    await viewAt(page, corner.x + WIDTH / 2, corner.y + HEIGHT);
    // Counted, not looked at: a screenshot waits for every font. No other text is in view
    const shown = async (): Promise<[string, number]> => {
      const { textsMode, texts, htmlTexts } = await readStats(page);
      return [textsMode, textsMode === 'html' ? htmlTexts : texts];
    };
    const element = (text: string) =>
      page.locator(`.brick-text[data-key="#${String(ids.get(text))}"]`);
    await expect(element('Already here Hxg')).toBeVisible();
    await expect(element('On its way Hxg')).toHaveCount(0);
    await zoomTo(page, 40);
    await expect.poll(shown).toEqual(['gpu', 1]);
    expect(await measures()).toBe(false);

    // Added to the texts the GPU draws, and drawn as the browser draws it
    arrive();
    await expect.poll(shown).toEqual(['gpu', 2]);
    await expect.poll(measures).toBe(true);
    const gpu = await inksAt(page, made, 'gpu');
    await zoomTo(page, 100);
    expectSame(made, await inksAt(page, made, 'html'), gpu);
    expect(warnings).toEqual([]);
  } finally {
    arrive();
    await remove(page, [...ids.values()]);
  }
});

interface Fixture {
  faces: { face: number; family: string; weight: number; italic: boolean }[];
  widths: { face: number; text: string; width: number }[];
}

test('measures each face in the browser as the server does', async ({ page }) => {
  const { faces, widths } = JSON.parse(
    readFileSync(
      new URL('../../../packages/contracts/fixtures/faces.json', import.meta.url),
      'utf8',
    ),
  ) as Fixture;
  await page.goto('/?stats');
  const cases = widths.map(({ face, text, width }) => {
    const row = faces[face];
    return {
      font: `${row?.italic ? 'italic ' : ''}${String(row?.weight)} 100px "${row?.family ?? ''}"`,
      text,
      width,
    };
  });
  const measured = await page.evaluate(async (asked) => {
    const context = document.createElement('canvas').getContext('2d');
    const found: number[] = [];

    for (const { font, text } of asked) {
      await document.fonts.load(font, text);

      if (context) {
        context.font = font;
      }

      // A character at a time, as the board sums them
      found.push(
        Array.from(text).reduce((sum, c) => sum + (context?.measureText(c).width ?? 0), 0) / 100,
      );
    }

    return found;
  }, cases);

  for (const [i, { font, text, width }] of cases.entries()) {
    expect(Math.abs((measured[i] ?? 0) - width), `${font}: ${text}`).toBeLessThan(0.02);
  }
});

test('sets the family, the weight and the line height from the inspector', async ({ page }) => {
  const corner = await emptyCorner();
  const text = 'Une ligne\nune autre\nune encore\net la fin';
  const made = brick(corner.x, corner.y, 200, 104, text);
  const ids = await create(page, [made]);
  const id = ids.get(text) ?? 0;

  try {
    const screen = await viewAt(page, made.x + 100, made.y + 52);
    const at = onScreen(screen, made.x + 100, made.y + 8);
    await page.mouse.click(at.x, at.y);
    const panel = page.getByRole('region', { name: 'Text' });
    const element = page.locator(`.brick-text[data-key="#${String(id)}"]`);

    await panel.getByRole('button', { name: 'Font: Inter' }).click();
    await page.getByRole('menuitemradio', { name: 'Font Source Serif 4' }).click();
    await panel.getByRole('button', { name: 'Weight: Regular' }).click();
    await page.getByRole('menuitemradio', { name: 'Weight Semibold' }).click();
    await expect(element).toHaveCSS('font-family', /Source Serif 4/u);
    await expect(element).toHaveCSS('font-weight', '600');

    // 200 %: four lines of 28 and the padding, the box grown to them; Auto: as it was
    const height = panel.getByRole('textbox', { name: 'Line height' });
    await expect(height).toHaveValue('Auto');
    await height.fill('200');
    await height.press('Enter');
    await expect.poll(async () => (await fieldsOn(page, id))?.height).toBe(4 * 28 + 24);
    await expect(element).toHaveCSS('line-height', '28px');
    await height.fill('100');
    await height.press('Enter');
    await expect.poll(async () => (await fieldsOn(page, id))?.height).toBe(4 * 14 + 24);

    // Kept by the server
    await expect
      .poll(async () => {
        await page.waitForTimeout(200);
        return page.evaluate(
          () => (window as unknown as { __board?: { pending: number } }).__board?.pending,
        );
      })
      .toBe(0);
    await viewAt(page, made.x + 100, made.y + 52);
    const kept = await fieldsOn(page, id);
    expect(kept?.font).toBe(fontOf(1, 2));
    expect(kept?.lineHeight).toBe(100);
    await expect(element).toHaveCSS('font-weight', '600');
  } finally {
    await remove(page, [id]);
  }
});
