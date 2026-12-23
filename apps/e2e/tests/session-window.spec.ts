// The Session window from end to end (docs/specs/session-recorder.md, step S3): a session recorded with a slowness put in
// on purpose, stopped from its dot, opened from what is then said; the finding chosen, shown on the timeline and copied
// as text; two recordings compared; one deleted. By the keyboard as much as by the mouse.
import { expect, test, type Page } from '../support/test.js';

interface Listed {
  id: string;
}

// What the page gives a script while it records
interface RecorderWindow {
  __recorder?: { id: string };
}

const listed = async (page: Page): Promise<string[]> =>
  ((await (await page.request.get('/v1/sessions')).json()) as { sessions: Listed[] }).sessions.map(
    ({ id }) => id,
  );

const copied = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

// A session of a second or two, the page's own thread held in the middle of a drag, whatever the PC: its frame is late
async function record(page: Page): Promise<string> {
  await page.keyboard.press('Control+Alt+s');
  const dot = page.locator('.session-dot');
  await expect(dot).toHaveText('0:01');
  const id = await page.evaluate(() => String((window as RecorderWindow).__recorder?.id));
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(740, 430, { steps: 4 });
  await page.evaluate(() => {
    const until = performance.now() + 180;

    while (performance.now() < until) {
      // Held on purpose
    }
  });
  await page.mouse.move(800, 480, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await dot.click();
  await expect(dot).toHaveCount(0);

  return id;
}

test('a session is recorded, opened, its finding chosen, copied, and compared', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Every worker's recordings are in one folder: this test touches none but its own
  const mine: string[] = [];
  await page.goto('/');
  await page.locator('.board-host canvas').first().waitFor();
  // The menu's lines, and with them the key, come once the board is shown
  await page.waitForLoadState('networkidle');
  mine.push(await record(page));
  const said = page.locator('.session-said');
  await expect(said).toContainText(/Recorded, 0:0\d/u);
  await expect(said).toContainText(/\d+ things? (was|were) slow/u);
  const opened = context.waitForEvent('page');
  await said.getByRole('button', { name: 'Open' }).click();
  const session = await opened;
  const errors: string[] = [];
  session.on('pageerror', (error) => errors.push(error.message));
  session.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });

  try {
    await expect(session.getByRole('group', { name: 'Figures' })).toContainText('frames shown');
    const findings = session.getByRole('navigation', { name: 'What was slow' });
    const late = findings.getByRole('button', { name: /late while/u }).first();
    await late.click();
    await expect(late).toHaveAttribute('aria-pressed', 'true');
    await expect(session.getByText('Its parts')).toBeVisible();

    // As text, for a developer or an agent
    await session.keyboard.press('Control+c');
    await expect(session.locator('.said')).toContainText('copied');
    const text = await copied(session);
    expect(text).toContain('late frames');
    expect(text).toMatch(/pnpm session report \S+/u);
    expect(session.url()).toMatch(/finding=\d+/u);

    // The same moment on the timeline, then the next late frame, all by the keyboard
    await session.keyboard.press('t');
    await expect(session.getByRole('application')).toBeVisible();
    await expect(session.locator('.cut-what')).toContainText('Frame, ');
    const range = await session.locator('.timeline-range').textContent();
    await session.keyboard.press('+');
    await expect(session.locator('.timeline-range')).not.toHaveText(String(range));
    await session.keyboard.press('Home');
    await expect(session.locator('.timeline-range')).toContainText('0:00');
    await session.keyboard.press('3');
    await expect(session.getByRole('columnheader', { name: 'Total' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    // Another recording, to compare with
    await page.bringToFront();
    mine.push(await record(page));
    await expect(said).toContainText('Recorded');
    await session.bringToFront();
    // The window's own focus brings the list again
    await session.reload();
    await expect(session.getByRole('group', { name: 'Figures' })).toBeVisible();
    await session.keyboard.press('c');
    await expect(session.getByRole('columnheader', { name: 'Verdict' })).toBeVisible();
    await session.keyboard.press('Control+c');
    await expect.poll(() => copied(session)).toContain('--against');
    await session.keyboard.press('Escape');
    await expect(session.getByRole('columnheader', { name: 'Verdict' })).toHaveCount(0);

    // One deleted, after the question
    await session.keyboard.press('Control+o');
    const list = session.getByRole('dialog', { name: 'Recordings' });
    await expect.poll(() => listed(page)).toContain(mine[0]);
    const row = list.getByRole('listitem').filter({ has: session.locator('[aria-current]') });
    await row.getByRole('button', { name: /^Delete / }).click();
    await expect(list).toContainText('Delete it?');
    await list.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(() => listed(page)).not.toContain(mine[0]);
    expect(errors).toEqual([]);
  } finally {
    await session.close();

    for (const id of mine) {
      await page.request.delete(`/v1/sessions/${id}`);
    }
  }
});

test('without a recording the window says how to make one; one that is gone says so', async ({
  page,
}) => {
  await page.route('**/v1/sessions', (route) => route.fulfill({ json: { sessions: [] } }));
  await page.goto('/session');
  await expect(page.getByRole('heading', { name: 'No recording yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record this session' })).toBeVisible();
  await page.goto('/session?recording=20200101-000000-none');
  await expect(page.getByText('This recording is no longer there.')).toBeVisible();
});
