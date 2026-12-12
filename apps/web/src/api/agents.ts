// The agents' routes (docs/specs/mcp.md): what agents may do in this project (nothing, read, or read
// and write), the setup an MCP client is given, and the journal of the steps they wrote, the last
// of which the person can undo. The agents themselves speak MCP at /mcp; the window only reads
// and sets this, through /v1/agents.

/** What agents may do: nothing, read the notebook, or read and write it. */
export type AgentMode = 'off' | 'read' | 'write';

/**
 * AgentStep
 *
 * Usage:  one write of an agent's, as File › Agents lists it: when, which tool, on which page,
 * what it did in a line, and whether it was undone.
 */
export interface AgentStep {
  id: number;
  at: string;
  tool: string;
  page: number | null;
  summary: string;
  undone: boolean;
}

/**
 * AgentSetup
 *
 * Usage:  what connects an MCP client: the JSON for its configuration, and Claude Code's command.
 * In the desktop app a command (`applied.exe mcp`), outside it the server's URL and token.
 */
export interface AgentSetup {
  kind: 'command' | 'http';
  config: string;
  claudeCode: string;
}

/**
 * AgentsState
 *
 * Usage:  the body of /v1/agents: the mode, the project agents work on, the setup (null before
 * the server listens), the journal's last steps (the latest first), and after an undo its summary.
 */
export interface AgentsState {
  mode: AgentMode;
  project: string;
  setup: AgentSetup | null;
  steps: AgentStep[];
  undone?: string;
}

/**
 * fetchAgents
 *
 * Returns: the agents' state; undefined when the server cannot say (an older one)
 */
export async function fetchAgents(): Promise<AgentsState | undefined> {
  try {
    const response = await fetch('/v1/agents');
    return response.ok ? ((await response.json()) as AgentsState) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * setAgentMode
 *
 * Args:    mode: what agents may do from now on
 * Returns: the agents' state with it
 */
export async function setAgentMode(mode: AgentMode): Promise<AgentsState> {
  const response = await fetch('/v1/agents', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });

  if (!response.ok) {
    throw new Error(`The agents' mode was not set (${String(response.status)}).`);
  }

  return (await response.json()) as AgentsState;
}

/**
 * undoAgentStep
 *
 * Returns: the agents' state once the last step is undone, its summary in `undone`
 * Purpose: rejects with what is in the way (a person's change since, the board replaced) when it
 *          cannot be undone, in words to show
 */
export async function undoAgentStep(): Promise<AgentsState> {
  const response = await fetch('/v1/agents/undo', { method: 'POST' });
  const body = (await response.json().catch(() => ({}))) as Partial<AgentsState> & {
    message?: string;
  };

  if (!response.ok) {
    throw new Error(body.message ?? 'The last agent change could not be undone.');
  }

  return body as AgentsState;
}
