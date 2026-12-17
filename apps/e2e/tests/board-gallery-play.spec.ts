// The gallery's product played through (docs/specs/variables-and-prefabs.md, acceptance criterion
// 5), on its light page and on its Dark one: from the first phone to the last with the mouse, the
// list scrolled under its fixed tab bar, a way back, and around to the first. The worker's board is
// the gallery for these tests, and given back as it was after them. It is seeded under a server that
// runs, which bakes nothing of it: every brick is live, and the texts of each phone are read there.
import { expect, test, type Page } from '@playwright/test';
import { boardFrame, distance, TOLERANCE } from '../support/board-view.js';
import { readStats } from '../support/stats.js';
import { colourAt, type Hooks, onScreen, type Place, rowAt } from '../support/test-bricks.js';
import { E2E, E2E_SQUARES, seedBoard, seedGallery } from '../servers.js';

// Each test plays eight screens, each awaited
const PLAYED_MS = 120_000;
// A phone's size, and how far apart two phones are (gallery-poc.json)
const PHONE = { width: 390, height: 844 };
const STEP = 470;
const PHONES = ['Discover', 'Journey', 'Dates', 'Boarding pass', 'On the way'] as const;
type Phone = (typeof PHONES)[number];

// Where each link is pressed, from its screen's corner
const CARD = { x: 150, y: 400 };
const TRIPS_TAB = { x: 228, y: 775 };
const DISCOVER_TAB = { x: 64, y: 775 };
const BACK = { x: 44, y: 82 };
const CHOOSE_DATES = { x: 270, y: 780 };
const BOOK_NOW = { x: 270, y: 764 };
const WALLET = { x: 195, y: 768 };
// The last place of the list once it is scrolled to its end: its photo's sky, and its card left of it
const LAST_PHOTO = { x: 64, y: 666 };
const BESIDE_LAST_PHOTO = { x: 28, y: 666 };

// Texts of each phone as it is first shown: a line through the middle of their letters
const TEXTS: Record<Phone, readonly Place[]> = {
  // "Where to next?" and "Close to you"
  Discover: [
    { x: 20, y: 105 },
    { x: 20, y: 563 },
  ],
  // "A week in Lofoten"
  Journey: [{ x: 20, y: 446 }],
  // "When?"
  Dates: [{ x: 145, y: 84 }],
  // "OSL"
  'Boarding pass': [{ x: 40, y: 332 }],
  // "Today"
  'On the way': [{ x: 20, y: 305 }],
};
const TEXT_PX = 100;

test.beforeAll(() => {
  seedGallery();
});

test.afterAll(() => {
  seedBoard(E2E_SQUARES);
});

interface PlayPage {
  page: Page;
  first: Place;
}

const placeOf = (first: Place, phone: Phone): Place => ({
  x: first.x + PHONES.indexOf(phone) * STEP,
  y: first.y,
});

// The gallery's page of that title opened, and Play started on it with nothing selected: it starts
// from the page's own first screen
async function play(page: Page, title: string): Promise<PlayPage> {
  const board = (await (await fetch(`${E2E.apiUrl}/v1/board`)).json()) as {
    notebook: { pages: { id: number; title: string }[] };
  };
  const id = board.notebook.pages.find((one) => one.title === title)?.id;
  const { starts } = (await (await fetch(`${E2E.apiUrl}/v1/play`)).json()) as {
    starts: Record<string, number>;
  };
  const start = `#${String(starts[String(id)])}`;

  await page.goto(`/?page=${String(id)}&stats`);
  await page.waitForFunction(() => (window as unknown as Hooks).__board !== undefined);
  await page.locator('canvas').first().waitFor();
  await page.keyboard.press('Control+Alt+P');
  await expect(page.locator('canvas.play-layer')).toBeVisible();

  const fields = await page.evaluate(
    (key) => (window as unknown as Hooks).__board?.fieldsOf(key) as Place | undefined,
    start,
  );
  expect(fields, 'the first screen').toBeDefined();
  return { page, first: { x: fields?.x ?? 0, y: fields?.y ?? 0 } };
}

// Waits for the view held on a phone
async function shows({ page, first }: PlayPage, phone: Phone): Promise<void> {
  const place = placeOf(first, phone);
  await expect
    .poll(
      async () => {
        const view = await readStats(page);
        return (
          Math.abs(view.centerX - (place.x + PHONE.width / 2)) < 2 &&
          Math.abs(view.centerY - (place.y + PHONE.height / 2)) < 2
        );
      },
      { message: phone },
    )
    .toBe(true);
  // The transition's end: it takes the clicks again
  await page.waitForTimeout(500);
}

async function at({ page, first }: PlayPage, phone: Phone, spot: Place): Promise<Place> {
  const place = placeOf(first, phone);
  const view = { view: await readStats(page), size: await boardFrame(page) };
  return onScreen(view, place.x + spot.x, place.y + spot.y);
}

async function press(on: PlayPage, phone: Phone, spot: Place): Promise<void> {
  const point = await at(on, phone, spot);
  await on.page.mouse.click(point.x, point.y);
}

// Waits for the texts of a phone: letters on the line, of another colour than what they lie on
async function written(on: PlayPage, phone: Phone): Promise<void> {
  for (const spot of TEXTS[phone]) {
    const point = await at(on, phone, spot);
    await expect
      .poll(
        async () => {
          const row = await rowAt(on.page, point.x, point.y, TEXT_PX);
          const under = row[0] ?? [];
          return row.filter((colour) => distance(colour, under) > 3 * TOLERANCE).length;
        },
        { message: `the text of ${phone} at ${String(spot.y)}` },
      )
      .toBeGreaterThan(5);
  }
}

for (const title of ['Visual POC', 'Northbound, dark']) {
  test(`${title}: played from the first phone to the last, back and around`, async ({ page }) => {
    test.setTimeout(PLAYED_MS);
    const on = await play(page, title);
    await shows(on, 'Discover');
    await written(on, 'Discover');

    // The list scrolls to its end under the tab bar, which stays: a tab still answers where it was.
    // The last place's photo lies below the screen until then, and no other phone has loaded it
    const row = await at(on, 'Discover', { x: 195, y: 620 });
    const photo = await at(on, 'Discover', LAST_PHOTO);
    const card = await at(on, 'Discover', BESIDE_LAST_PHOTO);
    await page.mouse.move(row.x, row.y);
    await page.mouse.wheel(0, 2000);
    await expect
      .poll(async () => distance(await colourAt(page, photo), await colourAt(page, card)))
      .toBeGreaterThan(3 * TOLERANCE);
    await press(on, 'Discover', TRIPS_TAB);
    await shows(on, 'On the way');
    await press(on, 'On the way', DISCOVER_TAB);
    await shows(on, 'Discover');
    await page.mouse.move(row.x, row.y);
    await page.mouse.wheel(0, -1000);
    await page.waitForTimeout(300);

    // Into a journey and back, then on to the last screen
    await press(on, 'Discover', CARD);
    await shows(on, 'Journey');
    await written(on, 'Journey');
    await press(on, 'Journey', BACK);
    await shows(on, 'Discover');
    await press(on, 'Discover', CARD);
    await shows(on, 'Journey');
    await press(on, 'Journey', CHOOSE_DATES);
    await shows(on, 'Dates');
    await written(on, 'Dates');
    await press(on, 'Dates', BACK);
    await shows(on, 'Journey');
    await press(on, 'Journey', CHOOSE_DATES);
    await shows(on, 'Dates');
    await press(on, 'Dates', BOOK_NOW);
    await shows(on, 'Boarding pass');
    await written(on, 'Boarding pass');
    await press(on, 'Boarding pass', WALLET);
    await shows(on, 'On the way');
    await written(on, 'On the way');

    // And around to the first
    await press(on, 'On the way', DISCOVER_TAB);
    await shows(on, 'Discover');
    await page.keyboard.press('Escape');
    await expect(page.locator('canvas.play-layer')).toBeHidden();
  });
}
