// Images as a person adds them (docs/specs/images.md, Tests and benchmark), at zoom 100 % left of
// the board, where it is empty: a picture made in the page (its left half red, its right half
// blue) pasted at the view's centre, uploaded, saved and drawn with its pixels; a corner dragged
// keeps its proportions; the inspector names it and gives its size in pixels; Download gives the
// file as it was added; read again after a reload, its pixels still drawn. Two files dropped, a
// picture and a text: the picture lands at the point, the text is refused with a message. The test
// deletes what it made.
import { expect, test, type Page } from '../support/test.js';
import { distance, query, savedChanges, viewAt } from '../support/board-view.js';
import { colourAt, emptyCorner, onScreen, remove } from '../support/test-bricks.js';

interface Row {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  image: string;
}

const RED = [220, 40, 40];
const BLUE = [40, 80, 220];

// The pictures saved within the rectangle, by id
function savedImages(area: { x: number; y: number; width: number; height: number }) {
  return query<Row>(
    `SELECT id, x, y, width, height, image FROM brick WHERE shape = 7
      AND x >= ?1 AND y >= ?2 AND x < ?3 AND y < ?4 ORDER BY id`,
    [area.x, area.y, area.x + area.width, area.y + area.height],
  );
}

// A PNG made in the page, its left half red and its right half blue, sent to the board's canvas as
// a paste (no point) or a drop (at a screen point), with other files after it
async function sendPicture(
  page: Page,
  how: { name: string; width: number; height: number; drop?: { x: number; y: number } },
  others: { name: string; type: string; text: string }[] = [],
): Promise<void> {
  await page.evaluate(
    async ({ how, others, red, blue }) => {
      const canvas = document.createElement('canvas');
      canvas.width = how.width;
      canvas.height = how.height;
      const g = canvas.getContext('2d');

      if (!g) {
        throw new Error('No 2D context');
      }

      g.fillStyle = `rgb(${red.join(',')})`;
      g.fillRect(0, 0, how.width / 2, how.height);
      g.fillStyle = `rgb(${blue.join(',')})`;
      g.fillRect(how.width / 2, 0, how.width / 2, how.height);
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/png');
      });
      const files = new DataTransfer();
      files.items.add(new File([blob ?? new Blob()], how.name, { type: 'image/png' }));

      for (const other of others) {
        files.items.add(new File([other.text], other.name, { type: other.type }));
      }

      const board = document.querySelector('canvas');

      if (how.drop) {
        const at = { clientX: how.drop.x, clientY: how.drop.y, bubbles: true, cancelable: true };
        board?.dispatchEvent(new DragEvent('dragover', { ...at, dataTransfer: files }));
        board?.dispatchEvent(new DragEvent('drop', { ...at, dataTransfer: files }));
      } else {
        board?.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }),
        );
      }
    },
    { how, others, red: RED, blue: BLUE },
  );
}

test('pastes, resizes in proportion, names, downloads and keeps a picture; drops another', async ({
  page,
}) => {
  const corner = await emptyCorner();
  const area = { x: corner.x - 1_500, y: corner.y - 1_500, width: 3_000, height: 3_000 };
  const made: number[] = [];

  try {
    const screen = await viewAt(page, corner.x, corner.y, { texts: false });
    await page.locator('canvas').focus();

    // Pasted: at the view's centre, its own size, saved once uploaded
    await sendPicture(page, { name: 'halves.png', width: 400, height: 200 });
    await expect.poll(async () => (await savedImages(area)).length).toBe(1);
    const [pasted] = await savedImages(area);
    made.push(pasted?.id ?? 0);
    expect(pasted).toMatchObject({ x: corner.x - 200, y: corner.y - 100, width: 400, height: 200 });
    expect(pasted?.image).toMatch(/^[0-9a-f]{64}$/);

    // Drawn with its pixels: red on its left, blue on its right
    const left = onScreen(screen, corner.x - 100, corner.y);
    const right = onScreen(screen, corner.x + 100, corner.y);
    await expect.poll(async () => distance(await colourAt(page, left), RED)).toBeLessThan(40);
    expect(distance(await colourAt(page, right), BLUE)).toBeLessThan(40);

    // Named in its File section, with its size in pixels; Original proportions in its Layout
    // (inspector-figma.md)
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await expect(inspector.getByRole('region', { name: 'File' })).toHaveText(
      /halves\.png · 400 × 200 px/,
    );
    await expect(inspector.getByRole('button', { name: 'Original proportions' })).toBeVisible();

    // Download: the file as it was added, under its name
    const downloading = page.waitForEvent('download');
    await inspector.getByRole('button', { name: 'Download the image' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('halves.png');

    // Its corner dragged right and down: wider, its proportions kept. The picture clicked first,
    // so the drag starts on its handle whatever the inspector's buttons did to the focus
    const centre = onScreen(screen, corner.x, corner.y);
    await page.mouse.click(centre.x, centre.y);
    // Just outside the corner: within its handle, off the bottom side's
    const outer = onScreen(screen, corner.x + 200, corner.y + 100);
    const handle = { x: outer.x + 3, y: outer.y + 3 };
    await page.mouse.move(handle.x, handle.y);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.move(handle.x + 200, handle.y + 40, { steps: 8 });
    await page.mouse.up();
    await savedChanges(page);
    await expect.poll(async () => (await savedImages(area))[0]?.width ?? 0).toBeGreaterThan(400);
    const [resized] = await savedImages(area);
    expect((resized?.width ?? 0) / (resized?.height ?? 1)).toBeCloseTo(2, 1);

    // Read again after a reload: still drawn with its pixels
    const again = await viewAt(page, corner.x, corner.y, { texts: false });
    const leftAgain = onScreen(again, corner.x - 100, corner.y);
    await expect.poll(async () => distance(await colourAt(page, leftAgain), RED)).toBeLessThan(40);

    // Dropped with a text file: the picture lands at the point, the text is refused
    const point = onScreen(again, corner.x, corner.y + 500);
    await sendPicture(page, { name: 'dropped.png', width: 300, height: 300, drop: point }, [
      { name: 'notes.txt', type: 'text/plain', text: 'hello' },
    ]);
    await expect(page.getByText('Only images can be added')).toBeVisible();
    await expect.poll(async () => (await savedImages(area)).length).toBe(2);
    const dropped = (await savedImages(area))[1];
    made.push(dropped?.id ?? 0);
    // At the drop's point, within a unit (the view is not on a whole pixel)
    expect(dropped?.x ?? 0).toBeCloseTo(corner.x - 150, -0.5);
    expect(dropped?.y ?? 0).toBeCloseTo(corner.y + 350, -0.5);
    expect(dropped).toMatchObject({ width: 300, height: 300 });
    // The same picture twice is kept once: a picture of another size is another
    expect(dropped?.image).not.toBe(pasted?.image);
  } finally {
    made.push(...(await savedImages(area)).map((row) => row.id));
    await remove(
      page,
      [...new Set(made)].filter((id) => id > 0),
    );
  }
});
