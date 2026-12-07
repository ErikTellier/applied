// The app's only page (docs/specs/whiteboard-engine.md, functionality 1, 6 and 7, and
// engine-optimisation.md, functionality 1): the board filling the window, drawn as soon as its
// description is read (the engine streams the rest), and the states where it cannot be shown:
// empty, the API failing, a browser without WebGL 2. With `?stats`, the stats overlay.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { fetchDescription, type BoardDescription } from '../api/client.js';
import { startBoard, type BoardEngine } from './board-engine.js';
import { StatsOverlay } from './stats-overlay.js';

/**
 * BoardPageDependencies
 *
 * Usage:  what the page calls, replaced by fakes in the tests.
 * Fields:
 *   - loadBoard:  the board's description (GET /v1/board), null when empty
 *   - startBoard: the engine drawing the board in a host element; it fails without WebGL 2
 */
export interface BoardPageDependencies {
  loadBoard: (signal: AbortSignal) => Promise<BoardDescription | null>;
  startBoard: (host: HTMLElement, board: BoardDescription) => Promise<BoardEngine>;
}

// The page's state: what it shows
type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; engine: BoardEngine }
  | { kind: 'empty' }
  | { kind: 'failed' }
  | { kind: 'no-webgl' };

const defaultDependencies: BoardPageDependencies = {
  loadBoard: fetchDescription,
  startBoard,
};

/**
 * BoardPage
 *
 * Args:    dependencies: what the page calls; showStats: whether to show the stats overlay
 * Returns: the page
 */
export function BoardPage({
  dependencies = defaultDependencies,
  showStats = false,
}: {
  dependencies?: BoardPageDependencies;
  showStats?: boolean;
}): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PageState>({ kind: 'loading' });

  useEffect(() => {
    const element = host.current;
    const controller = new AbortController();
    let engine: BoardEngine | undefined;

    const show = async (): Promise<void> => {
      // No probe of WebGL 2 first: a context costs some 10 ms on the way to the preview, and the
      // engine's own fails the same way, below
      if (!element) {
        setState({ kind: 'no-webgl' });
        return;
      }

      setState({ kind: 'loading' });
      let board: BoardDescription | null;

      try {
        board = await dependencies.loadBoard(controller.signal);
      } catch {
        if (!controller.signal.aborted) {
          setState({ kind: 'failed' });
        }

        return;
      }

      if (!board) {
        setState({ kind: 'empty' });
        return;
      }

      try {
        engine = await dependencies.startBoard(element, board);
      } catch {
        setState({ kind: 'no-webgl' });
        return;
      }

      if (controller.signal.aborted) {
        engine.stop();
        return;
      }

      setState({ kind: 'ready', engine });
    };

    void show();

    return () => {
      controller.abort();
      engine?.stop();
    };
  }, [dependencies, attempt]);

  return (
    <main className="board-page">
      <div ref={host} className="board-host" data-testid="board-host" />
      {state.kind === 'empty' && (
        <Message title="Le tableau est vide">
          Remplissez-le, par exemple avec <code>pnpm seed --count 100000</code>, puis rechargez la
          page.
        </Message>
      )}
      {state.kind === 'failed' && (
        <Message title="Le tableau n'a pas pu être chargé">
          L&apos;API ne répond pas ou a renvoyé une erreur.
          <button
            type="button"
            onClick={() => {
              setAttempt((count) => count + 1);
            }}
          >
            Réessayer
          </button>
        </Message>
      )}
      {state.kind === 'no-webgl' && (
        <Message title="Ce navigateur ne peut pas afficher le tableau">
          Il lui faut WebGL 2 : essayez une version récente de Chrome, Firefox ou Edge.
        </Message>
      )}
      {showStats && state.kind === 'ready' && <StatsOverlay engine={state.engine} />}
    </main>
  );
}

/**
 * Message
 *
 * Args:    title: what happened; children: what to do
 * Returns: a message in the middle of the page
 */
function Message({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div className="board-message" role="alert">
      <p className="board-message-title">{title}</p>
      <p>{children}</p>
    </div>
  );
}
