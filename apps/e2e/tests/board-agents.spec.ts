// Agents as a person meets them (docs/specs/mcp.md, use cases 1, 2 and 6, criteria 1, 5 and 6),
// with the real mouse and an MCP client played by the test through /mcp:
// - the project's menu's Agents is off at first; Read and write lets agents in, and Copy setup is
//   offered;
// - a page an agent makes shows in the lists, and a diagram it draws shows on the open page, laid
//   out, within the 2 s poll;
// - the journal lists each step, and "Undo the last agent change" takes the last one back.
// Each test turns agents off and deletes the pages it made: the notebook as it found it.
import { expect, test, type Page } from '../support/test.js';
import { E2E } from '../servers.js';
import { authorization, call, reset } from '../support/agents.js';
import { readStats } from '../support/stats.js';

test.setTimeout(60_000);

// The agents' panel opened from the project's menu, at the tree's top
// (docs/specs/whiteboard-shell.md, item 2)
async function openAgents(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Project / }).click();
  await page
    .getByRole('menu', { name: 'Project' })
    .getByRole('menuitem', { name: 'Agents' })
    .click();
  await expect(page.getByRole('dialog', { name: 'Agents' })).toBeVisible();
}

// The project's menu's Agents opened, and agents let in to read and write
async function letAgentsIn(page: Page): Promise<void> {
  await openAgents(page);
  const panel = page.getByRole('dialog', { name: 'Agents' });
  await expect(panel.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('radio', { name: 'Read and write' }).click();
  await expect(panel.getByRole('radio', { name: 'Read and write' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
}

test.beforeEach(reset);
test.afterEach(reset);

test('lets agents in from the project menu, shows what they draw and undoes it', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Project / })).toBeEnabled();
  // Off at first: an agent is refused even with the token
  const off = await fetch(`${E2E.apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authorization() },
    body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
  });
  expect(off.status).toBe(403);

  await letAgentsIn(page);
  const panel = page.getByRole('dialog', { name: 'Agents' });
  await expect(panel.getByRole('button', { name: 'Copy setup' })).toBeEnabled();

  // A page made by an agent shows in the lists; its diagram on the page once opened
  const made = await call('create_page', { title: 'Order service' });
  expect(made.error).toBe(false);
  const id = made.value['page'] as number;
  await expect(page.getByRole('button', { name: 'Order service', exact: true })).toBeVisible({
    timeout: 5_000,
  });
  // Opened with the stats overlay, which counts the bricks drawn: none yet
  await page.goto(`/?stats&page=${String(id)}`);
  await expect.poll(async () => (await readStats(page)).mode, { timeout: 10_000 }).not.toBe('');
  expect((await readStats(page)).drawn).toBe(0);

  const drawn = await call('draw_diagram', {
    page: id,
    layout: 'tree',
    nodes: [
      { key: 'api', text: 'Orders API' },
      { key: 'pay', text: 'Payments' },
      { key: 'db', text: 'Orders DB' },
    ],
    edges: [
      { from: 'api', to: 'pay' },
      { from: 'api', to: 'db', label: 'writes' },
    ],
  });
  expect(drawn.error).toBe(false);

  // On the open page within the poll: the frame and its three nodes drawn
  await expect.poll(async () => (await readStats(page)).drawn, { timeout: 5_000 }).toBe(4);

  // The journal lists both steps; the diagram undone, then refused for the page
  await openAgents(page);
  const latest = panel.getByRole('listitem');
  await expect(latest.nth(0)).toContainText('Diagram drawn');
  await expect(latest.nth(1)).toContainText('New page');
  await expect(latest.nth(1)).toContainText('Order service');
  await panel.getByRole('button', { name: 'Undo the last agent change' }).click();
  await expect(panel.getByText(/^Undone: Drew a tree diagram/)).toBeVisible();
  const read = await call('read_whiteboard', { page: id });
  expect(read.value['total']).toBe(0);
});
