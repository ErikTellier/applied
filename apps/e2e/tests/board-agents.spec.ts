// Agents as a person meets them (docs/specs/mcp.md, use cases 1, 2 and 6, criteria 1, 5 and 6),
// with the real mouse and an MCP client played by the test through /mcp:
// - the project's menu's Agents is off at first; Read and write lets agents in, and Copy setup is
//   offered;
// - a page an agent makes shows in the lists, and a diagram it draws shows on the open page, laid
//   out, within the 2 s poll;
// - a note shown and untouched takes the text an agent writes;
// - the journal lists each step, and "Undo the last agent change" takes the last one back.
// Each test turns agents off and deletes the pages it made: the notebook as it found it.
import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../servers.js';
import { readStats } from '../support/stats.js';

test.setTimeout(60_000);

interface Listed {
  pages: { id: number; region: number; title: string }[];
  sections: { id: number }[];
}

interface Called {
  error: boolean;
  value: Record<string, unknown>;
}

// The Authorization header the agents' setup gives a client
async function authorization(): Promise<string> {
  const state = (await (await fetch(`${E2E.apiUrl}/v1/agents`)).json()) as {
    setup: { config: string };
  };
  const server = (
    JSON.parse(state.setup.config) as {
      mcpServers: { applied: { headers: { Authorization: string } } };
    }
  ).mcpServers.applied;

  return server.headers.Authorization;
}

// One MCP tool called as a client would, with the token the agents' setup gives
async function call(name: string, args: Record<string, unknown>): Promise<Called> {
  const response = await fetch(`${E2E.apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authorization() },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const body = (await response.json()) as {
    result: { isError?: boolean; content: { text: string }[] };
  };
  const text = body.result.content[0]?.text ?? '';
  const error = body.result.isError === true;

  return {
    error,
    value: error ? { message: text } : (JSON.parse(text) as Record<string, unknown>),
  };
}

async function notebook(): Promise<Listed> {
  const response = await fetch(`${E2E.apiUrl}/v1/board`);
  return ((await response.json()) as { notebook: Listed }).notebook;
}

// Agents off and the pages and sections made since deleted
async function reset(): Promise<void> {
  await fetch(`${E2E.apiUrl}/v1/agents`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'off' }),
  });
  const { sections, pages } = await notebook();

  for (const section of sections.slice(1)) {
    await fetch(`${E2E.apiUrl}/v1/sections/${String(section.id)}`, { method: 'DELETE' });
  }

  for (const entry of pages.filter((candidate) => candidate.region !== 0)) {
    await fetch(`${E2E.apiUrl}/v1/pages/${String(entry.id)}`, { method: 'DELETE' });
  }
}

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
  const made = await call('create_page', { title: 'Order service', kind: 'whiteboard' });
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

test('a note shown and untouched takes what an agent writes', async ({ page }) => {
  await page.goto('/');
  await letAgentsIn(page);
  await page.keyboard.press('Escape');
  const made = await call('create_page', { title: 'Billing', kind: 'note' });
  const id = made.value['page'] as number;
  await page.goto(`/?page=${String(id)}`);
  await expect(page.getByTestId('note-page')).toBeVisible();
  await expect(page.locator('.cm-content')).toBeVisible();

  const written = await call('write_note', {
    page: id,
    text: '# Billing\n\nIt sends the invoices.',
    revision: 0,
  });
  expect(written.error).toBe(false);
  await expect(page.locator('.cm-content')).toContainText('It sends the invoices.', {
    timeout: 5_000,
  });

  const edited = await call('edit_note', {
    page: id,
    old_text: 'the invoices.',
    new_text: 'the invoices and keeps the payments.',
  });
  expect(edited.error).toBe(false);
  await expect(page.locator('.cm-content')).toContainText('keeps the payments.', {
    timeout: 5_000,
  });

  // Undone from the project menu's Agents, opened over the note: the note as the first write
  // left it
  await openAgents(page);
  await page
    .getByRole('dialog', { name: 'Agents' })
    .getByRole('button', { name: 'Undo the last agent change' })
    .click();
  await expect(page.locator('.cm-content')).not.toContainText('keeps the payments.', {
    timeout: 5_000,
  });
  await expect(page.locator('.cm-content')).toContainText('It sends the invoices.');
});
