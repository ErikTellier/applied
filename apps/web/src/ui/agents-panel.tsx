// File › Agents (docs/specs/mcp.md, Key functionality 1 and 8): a small panel under the ribbon
// where the person lets MCP agents into the project (off, read only, read and write), copies the
// setup an MCP client needs, sees the journal of what agents wrote, and undoes the last of it.
// The panel reads the agents' state when it opens and every 2 s while open, so a step an agent
// writes meanwhile shows; Escape or a click outside closes it.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  fetchAgents,
  setAgentMode,
  undoAgentStep,
  type AgentMode,
  type AgentsState,
} from '../api/agents.js';

// How often the open panel reads the journal again, in ms
const REFRESH_MS = 2000;

// The modes, as the switch shows them
const MODES: readonly { mode: AgentMode; label: string; hint: string }[] = [
  { mode: 'off', label: 'Off', hint: 'No agent can reach this project.' },
  { mode: 'read', label: 'Read only', hint: 'Agents read the notebook; they change nothing.' },
  {
    mode: 'write',
    label: 'Read and write',
    hint: 'Agents read the notebook and write notes, pages and diagrams. Each change can be undone here.',
  },
];

// The tools' names, as the journal says them
const TOOL_WORDS: Record<string, string> = {
  create_section: 'New section',
  create_page: 'New page',
  rename_page: 'Page renamed',
  move_page: 'Page moved',
  write_note: 'Note written',
  edit_note: 'Note edited',
  draw_diagram: 'Diagram drawn',
  edit_whiteboard: 'Whiteboard edited',
  place_page_card: 'Card placed',
};

/**
 * AgentsPanel
 *
 * Args:    state: the agents' state as last read; onState: a new state read or set (the title
 *          bar's mark follows it); onClose: the panel closed
 * Returns: the panel
 */
export function AgentsPanel({
  state,
  onState,
  onClose,
}: {
  state: AgentsState | undefined;
  onState: (state: AgentsState) => void;
  onClose: () => void;
}): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  // Read now and every 2 s while open
  useEffect(() => {
    let live = true;
    const read = (): void => {
      void fetchAgents().then((next) => {
        if (live && next) {
          onState(next);
        }
      });
    };

    read();
    const timer = window.setInterval(read, REFRESH_MS);

    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [onState]);

  // Escape, or a press outside it and outside the buttons that open it, closes it
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Element | null;

      if (
        target &&
        !root.current?.contains(target) &&
        target.closest('[data-agents-opener]') === null
      ) {
        onClose();
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);

  const mode = state?.mode ?? 'off';
  const steps = state?.steps ?? [];
  const last = steps.find((step) => !step.undone);

  const choose = (next: AgentMode): void => {
    setMessage(undefined);
    void setAgentMode(next).then(onState, (error: unknown) => {
      setMessage(error instanceof Error ? error.message : String(error));
    });
  };

  const copy = (): void => {
    const setup = state?.setup;

    if (!setup) {
      return;
    }

    void navigator.clipboard.writeText(setup.config).then(
      () => {
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
        }, 2000);
      },
      () => {
        setMessage('The setup could not be copied.');
      },
    );
  };

  const undo = (): void => {
    setBusy(true);
    setMessage(undefined);
    void undoAgentStep()
      .then(
        (next) => {
          onState(next);
          setMessage(next.undone === undefined ? undefined : `Undone: ${next.undone}`);
        },
        (error: unknown) => {
          setMessage(error instanceof Error ? error.message : String(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div ref={root} className="agents-panel" role="dialog" aria-label="Agents">
      <div className="agents-panel-head">
        <h2>Agents</h2>
        <p>
          AI agents (Claude and other MCP clients) can read and write this notebook while applied is
          open.
        </p>
      </div>
      <div className="agents-panel-modes" role="radiogroup" aria-label="What agents may do">
        {MODES.map((option) => (
          <button
            key={option.mode}
            type="button"
            role="radio"
            aria-checked={mode === option.mode}
            className="agents-panel-mode"
            onClick={() => {
              choose(option.mode);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="agents-panel-hint">{MODES.find((option) => option.mode === mode)?.hint}</p>
      <div className="agents-panel-setup">
        <button
          type="button"
          className="agents-panel-button"
          disabled={!state?.setup}
          onClick={copy}
        >
          {copied ? 'Copied' : 'Copy setup'}
        </button>
        <span>
          {state?.setup?.kind === 'http'
            ? 'Paste it in an MCP client’s configuration. It holds this session’s address and key.'
            : 'Paste it in an MCP client’s configuration (Claude Desktop, Claude Code, …).'}
        </span>
      </div>
      {state?.setup && (
        <details className="agents-panel-code">
          <summary>Claude Code</summary>
          <code>{state.setup.claudeCode}</code>
        </details>
      )}
      <div className="agents-panel-journal">
        <div className="agents-panel-journal-head">
          <h3>What agents changed</h3>
          <button
            type="button"
            className="agents-panel-button"
            disabled={last === undefined || busy}
            onClick={undo}
          >
            Undo the last agent change
          </button>
        </div>
        {message !== undefined && (
          <p className="agents-panel-message" role="status">
            {message}
          </p>
        )}
        {steps.length === 0 ? (
          <p className="agents-panel-empty">No agent has changed this project yet.</p>
        ) : (
          <ol className="agents-panel-steps">
            {steps.map((step) => (
              <li key={step.id} className={step.undone ? 'agents-panel-undone' : undefined}>
                <time dateTime={step.at}>{timeOf(step.at)}</time>
                <span className="agents-panel-tool">{TOOL_WORDS[step.tool] ?? step.tool}</span>
                <span className="agents-panel-summary" title={step.summary}>
                  {step.summary}
                </span>
                {step.undone && <span className="agents-panel-tag">Undone</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

// A step's time: the hour today, the day and hour before
function timeOf(at: string): string {
  const date = new Date(at);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const today = new Date().toDateString() === date.toDateString();
  const hour = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

  return today
    ? hour
    : `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${hour}`;
}
