// An MCP client played by a test through /mcp, with the token the agents' setup gives, and the project
// given back as the test found it (docs/specs/mcp.md).
import { E2E } from '../servers.js';

interface Listed {
  pages: { id: number; region: number; title: string }[];
  sections: { id: number }[];
}

interface Called {
  error: boolean;
  value: Record<string, unknown>;
}

// The Authorization header the agents' setup gives a client
export async function authorization(apiUrl = E2E.apiUrl): Promise<string> {
  const state = (await (await fetch(`${apiUrl}/v1/agents`)).json()) as {
    setup: { config: string };
  };
  const server = (
    JSON.parse(state.setup.config) as {
      mcpServers: { applied: { headers: { Authorization: string } } };
    }
  ).mcpServers.applied;

  return server.headers.Authorization;
}

// One MCP tool called as a client would, with the token the agents' setup gives; on another stand than
// the tests' for the bench
export async function call(
  name: string,
  args: Record<string, unknown>,
  apiUrl = E2E.apiUrl,
): Promise<Called> {
  const response = await fetch(`${apiUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: await authorization(apiUrl) },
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
export async function reset(): Promise<void> {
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
