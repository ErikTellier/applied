// The page works under its content policy (crates/applied-server/src/site.rs,
// docs/specs/faster-safer-development.md, Security): the policy is sent with no 'unsafe-eval',
// and the board opened, drawn at several zooms, refuses nothing: no code evaluated from a string
// (PixiJS's uniforms and shaders go through `pixi.js/unsafe-eval`), no inline style or script.
import { expect, test, type Page } from '../support/test.js';
import { zoomWheel } from '../support/board-view.js';
import { readStats } from '../support/stats.js';

// What the page reported refusing, gathered from the first script on
interface Refusals {
  violations: string[];
}

// Every refusal of the policy, as the page sees it and as the browser's console says it
async function watchRefusals(page: Page): Promise<string[]> {
  const refused: string[] = [];

  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) {
      refused.push(message.text());
    }
  });
  await page.addInitScript(() => {
    const seen: Refusals = { violations: [] };

    Object.assign(window, { appliedRefusals: seen });
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.violations.push(`${event.violatedDirective}: ${event.blockedURI} ${event.sample}`);
    });
  });

  return refused;
}

test('the board is drawn under a policy without unsafe-eval, refusing nothing', async ({
  page,
}) => {
  const refused = await watchRefusals(page);
  const response = await page.goto('/?stats');
  const policy = (await response?.headerValue('content-security-policy')) ?? '';

  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('unsafe-eval');

  await expect(page.getByText('Select something to see its properties here.')).toBeVisible();
  await expect.poll(async () => (await readStats(page)).drawn).toBeGreaterThan(0);

  // Out, then in: other levels of detail, their shaders built and their uniforms uploaded
  await page.mouse.move(600, 400);
  for (const px of [400, 400, -400, -400, -400]) {
    await zoomWheel(page, px);
  }
  await expect.poll(async () => (await readStats(page)).drawn).toBeGreaterThan(0);

  const violations = await page.evaluate(
    () => (window as unknown as { appliedRefusals: Refusals }).appliedRefusals.violations,
  );

  expect(violations).toEqual([]);
  expect(refused).toEqual([]);
});
