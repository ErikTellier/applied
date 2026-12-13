// The app's only page (docs/specs/whiteboard-engine.md, functionality 1, 6 and 7, and
// engine-optimisation.md, functionality 1; docs/specs/notebook.md, Key functionality 6): the title
// bar, the ribbon and the notebook's lists around the board, which is drawn as soon as its
// description is read (the engine streams the rest); and the states where it cannot be shown: no
// board, the API failing, a browser without WebGL 2. With `?stats`, the stats overlay.
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { fetchDescription, type BoardDescription } from '../api/client.js';
import { IconLibrary } from '../ui/icon-library.js';
import {
  fetchProject,
  projectCommand,
  type ProjectCommand,
  type ProjectInfo,
} from '../api/project.js';
import { fetchAgents, type AgentsState } from '../api/agents.js';
import { AgentsPanel } from '../ui/agents-panel.js';
import { ProblemsCount, ProblemsPanel } from '../ui/problems-panel.js';
import type { DatabaseEditing } from '../diagrams/database-model.js';
import { checksOf, type PageChecks } from '../diagrams/database-checks.js';
import type {
  ColumnFocus,
  PartFocus,
  DatabasePanelTab,
  PanelFocus,
} from '../ui/database-panel/database-panel.js';
import {
  databaseTabName,
  selectionId,
  type DatabaseActions,
} from '../ui/database-panel/database-actions.js';
import { devDatabase } from '../ui/database-panel/dev-database.js';
import { useEditingVersion } from '../ui/database-panel/fields.js';
import {
  pageChecked,
  type NotebookPage,
  type PageChecked,
  type PageProblem,
} from '../api/notebook.js';
import { selectionTab, type InspectorActions } from '../ui/inspector.js';
import { PageTree } from '../ui/shell/page-tree.js';
import { TopBar } from '../ui/shell/top-bar.js';
import { Dock } from '../ui/shell/dock.js';
import { ToolBar } from '../ui/shell/tool-bar.js';
import type { PaletteCommand } from '../ui/shell/palette-match.js';
import { PageHeader } from '../ui/page-header.js';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import {
  FIXED,
  RIBBON_COMMANDS,
  recentCommands,
  type NoteBlock,
  type NoteLine,
  type NoteMark,
  type RibbonAction,
  type RibbonCommand,
  ribbonPageOf,
} from '../ui/ribbon/commands.js';
import type { Pick as Found } from '../ui/search-box.js';
import { NotePage } from '../ui/note-page.js';
import type { NoteCommands } from '../notes/MarkdownEditor.js';
import { ZoomMenu } from '../ui/zoom-menu.js';
import { ModelAsk, ModelPicker } from '../ui/model-picker.js';
import { CARD_SIZE, startBoard, ZOOM_STEP, type BoardEngine } from './board-engine.js';
import { PAGE_DRAG_TYPE } from './notebook.js';
import type { ShownInspector } from './inspector-state.js';
import type { SaveState, ShellState, Tool } from './shell-store.js';
import { StatsOverlay } from './stats-overlay.js';
import { shownColumns } from '../diagrams/database-layout.js';

// A Database page's side panel and ribbon tab, loaded only when a Database page opens, so the
// JavaScript loaded first stays as small as other pages need (docs/specs/database-editor.md)
const DatabasePanel = lazy(() =>
  import('../ui/database-panel/database-panel.js').then((module) => ({
    default: module.DatabasePanel,
  })),
);
// The shell's inspector and Ctrl+K's palette, loaded on first use, so the first script does not
// grow (docs/specs/whiteboard-shell.md, Technical requirements)
const InspectorPanel = lazy(() =>
  import('../ui/shell/inspector-panel.js').then((module) => ({ default: module.InspectorPanel })),
);
const CommandPalette = lazy(() =>
  import('../ui/shell/command-palette.js').then((module) => ({ default: module.CommandPalette })),
);
// The selection's bar and the context menu, fetched once the board is shown, outside the first
// script: the first selection or right-click comes later
const SelectionBar = lazy(() =>
  import('../ui/shell/selection-bar.js').then((module) => ({ default: module.SelectionBar })),
);
const ContextMenu = lazy(() =>
  import('../ui/shell/context-menu.js').then((module) => ({ default: module.ContextMenu })),
);
// Where the inspector's being shown is remembered
const INSPECTOR_KEY = 'applied.inspector';

// Whether a key goes to a field being typed in, not to the page
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

/**
 * BoardPageDependencies
 *
 * Usage:  what the page calls, replaced by fakes in the tests.
 * Fields:
 *   - loadBoard:  the board's description (GET /v1/board), null when empty
 *   - startBoard: the engine drawing the board in a host element; it fails without WebGL 2
 *   - loadProject: the project's commands the desktop app offers (GET /v1/project)
 *   - sendCommand: one handed to the app
 */
export interface BoardPageDependencies {
  loadBoard: (signal: AbortSignal) => Promise<BoardDescription | null>;
  startBoard: (host: HTMLElement, board: BoardDescription) => Promise<BoardEngine>;
  loadProject?: () => Promise<ProjectInfo>;
  sendCommand?: (command: ProjectCommand, path?: string) => Promise<void>;
}

// The page's state: what it shows
type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; engine: BoardEngine }
  | { kind: 'empty' }
  | { kind: 'failed' }
  | { kind: 'no-webgl' };

// How often the desktop app's project (its update's state) is read again, in ms
const PROJECT_POLL_MS = 30_000;

const defaultDependencies: BoardPageDependencies = {
  loadBoard: fetchDescription,
  startBoard,
  loadProject: fetchProject,
  sendCommand: projectCommand,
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

  const engine = state.kind === 'ready' ? state.engine : undefined;

  return (
    <Shell engine={engine} host={host} dependencies={dependencies}>
      {state.kind === 'empty' && (
        <Message title="No board">
          The server describes none: restart it, it creates an empty one, or fill it with{' '}
          <code>pnpm seed --count 100000</code>, then reload the page.
        </Message>
      )}
      {state.kind === 'failed' && (
        <Message title="The board could not be loaded">
          The server does not answer or answered an error.
          <button
            type="button"
            onClick={() => {
              setAttempt((count) => count + 1);
            }}
          >
            Retry
          </button>
        </Message>
      )}
      {state.kind === 'no-webgl' && (
        <Message title="This browser cannot show the board">
          It needs WebGL 2: try a recent Chrome, Firefox or Edge.
        </Message>
      )}
      {showStats && engine && <StatsOverlay engine={engine} />}
    </Shell>
  );
}

// A store's value, or a default while there is no engine yet
const nothing = (): (() => void) => () => undefined;

// What the shell shows, from the engine's store, none before the board is shown
function useShell(engine: BoardEngine | undefined): ShellState | undefined {
  return useSyncExternalStore(engine?.shell.subscribe ?? nothing, () => engine?.shell.get());
}

// What the inspector shows, from the engine's store, none before the board is shown
function useInspector(engine: BoardEngine | undefined): ShownInspector | null {
  return useSyncExternalStore(
    engine?.inspector.subscribe ?? nothing,
    () => engine?.inspector.get() ?? null,
  );
}

// A diagram page's problems (docs/specs/diagram-pages.md, items 6 and 7): asked again each time
// what it shows is saved, or its checks change (`asked`), none on another page or while the API
// does not answer; with those ignored and the counts (docs/specs/database-design-checks.md)
function useProblems(page: NotebookPage | undefined, saved: boolean, asked: number): PageChecked {
  // The problems found, with the page they are of: another page's are never shown
  const [found, setFound] = useState<{ id: number; checked: PageChecked }>();
  const id = page?.kind === 'diagram' ? page.id : undefined;

  useEffect(() => {
    if (id === undefined || !saved) {
      return;
    }

    let current = true;
    pageChecked(id)
      .then((checked) => {
        if (current) {
          setFound({ id, checked });
        }
      })
      .catch(() => undefined);

    return () => {
      current = false;
    };
  }, [id, saved, asked]);

  return found !== undefined && found.id === id ? found.checked : NO_PROBLEMS;
}

// A page with no problems found yet
const NO_PROBLEMS: PageChecked = {
  problems: [],
  ignored: [],
  counts: { error: 0, warning: 0, hint: 0, ignored: 0 },
};

// The problems the board marks and the pill counts: errors and warnings, hints aside
// (docs/specs/database-design-checks.md, item 2)
function marked(problems: readonly PageProblem[]): PageProblem[] {
  return problems.filter((problem) => problem.severity !== 'hint');
}

// A page's card as it would land, in pixels of the board's area
interface CardDrop {
  left: number;
  top: number;
  width: number;
  height: number;
}

// The card a drag over the board would make, centred on the pointer, sized at the zoom; none
// for a drag that is not a page of the lists (docs/specs/ribbon-unified.md, item 12)
function cardDropOf(event: DragEvent<HTMLElement>, zoom: number | undefined): CardDrop | undefined {
  if (!event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) {
    return undefined;
  }

  const box = event.currentTarget.getBoundingClientRect();
  const scale = (zoom ?? 100) / 100;
  const width = CARD_SIZE.width * scale;
  const height = CARD_SIZE.height * scale;

  return {
    left: Math.round(event.clientX - box.left - width / 2),
    top: Math.round(event.clientY - box.top - height / 2),
    width: Math.round(width),
    height: Math.round(height),
  };
}

// The page's frame (docs/specs/notebook.md, Key functionality 6): the title bar, the ribbon (its
// fixed tabs, and the selection's tab while something is selected), the notebook's lists, then
// the page: the board, its header, the zoom menu, the hint of an empty board. The interface
// hidden (docs/specs/zoom-menu.md) leaves the board and the zoom menu alone. The page's title
// follows the board's. A control pressed gives the keyboard back to the board
function Shell({
  engine,
  host,
  dependencies,
  children,
}: {
  engine: BoardEngine | undefined;
  host: RefObject<HTMLDivElement | null>;
  dependencies: BoardPageDependencies;
  children: ReactNode;
}): ReactElement {
  const shell = useShell(engine);
  const inspector = useInspector(engine);
  // The inspector shown beside the board, remembered (docs/specs/whiteboard-shell.md, item 1)
  const [inspectorShown, setInspectorShown] = useState(
    () => window.localStorage.getItem(INSPECTOR_KEY) !== 'hidden',
  );
  useEffect(() => {
    window.localStorage.setItem(INSPECTOR_KEY, inspectorShown ? 'shown' : 'hidden');
  }, [inspectorShown]);
  // Ctrl+K's palette open (item 8)
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Each tool's settings, for the tool's bar (item 4)
  const toolSettings = useSyncExternalStore(engine?.toolSettings.subscribe ?? nothing, () =>
    engine?.toolSettings.get(),
  );
  // The notebook's lists hidden to give the page the window (docs/specs/notebook.md, item 6)
  const [listsHidden, setListsHidden] = useState(false);
  // Insert's Image's file picker (docs/specs/ribbon-tools.md)
  // Its element is kept in state, not a ref: Ctrl+K's commands, made during the render, open it
  // once run, and React's rules forbid a ref anywhere a render's function may reach
  const [imagePicker, setImagePicker] = useState<HTMLInputElement | null>(null);
  // What the desktop app offers of the project (docs/specs/notebook.md, step 4)
  const [project, setProject] = useState<ProjectInfo | undefined>(undefined);
  // What agents may do, and File › Agents' panel open (docs/specs/mcp.md)
  const [agents, setAgents] = useState<AgentsState | undefined>(undefined);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const closeAgents = useCallback(() => {
    setAgentsOpen(false);
  }, []);
  // The problems' panel of a diagram page (docs/specs/diagram-pages.md, item 7)
  const [problemsOpen, setProblemsOpen] = useState(false);
  const closeProblems = useCallback(() => {
    setProblemsOpen(false);
  }, []);

  useEffect(() => {
    let current = true;

    void fetchAgents().then((state) => {
      if (current && state) {
        setAgents(state);
      }
    });

    return () => {
      current = false;
    };
  }, []);
  const { loadProject, sendCommand } = dependencies;

  useEffect(() => {
    let current = true;
    let timer: number | undefined;
    const load = (): void => {
      void loadProject?.().then((info) => {
        if (!current) {
          return;
        }

        setProject(info);

        // In the desktop app, read again now and then: its update is checked and downloaded on
        // its own, and the window offers it once ready (docs/specs/releases.md)
        if (info.desktop && timer === undefined) {
          timer = window.setInterval(load, PROJECT_POLL_MS);
        }
      });
    };
    load();

    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [loadProject]);

  // A command handed to the app; a recent project taken off the list, the list read again
  const command = (name: ProjectCommand, path?: string): void => {
    void sendCommand?.(name, path)
      .then(async () => {
        if (name === 'forget' && loadProject) {
          setProject(await loadProject());
        }

        // A check under way is shown as it goes: read again as it moves on
        if (name === 'check' && loadProject) {
          for (const wait of [300, 2000, 8000]) {
            await new Promise((done) => window.setTimeout(done, wait));
            setProject(await loadProject());
          }
        }
      })
      .catch(() => undefined);
  };
  const page = shell?.notebook.pages.find((candidate) => candidate.id === shell.page);
  // A note shows its text in place of the board (docs/specs/notes.md): its own saving's state,
  // the words a search picked in it, and its editor's commands for the ribbon
  const note = page?.kind === 'note';
  const [noteSave, setNoteSave] = useState<SaveState>('saved');
  const [noteReveal, setNoteReveal] = useState<string>();
  const [noteCommands, setNoteCommands] = useState<NoteCommands>();
  const hidden = shell?.uiHidden ?? false;
  // A note has no selection's tab: its text is not bricks. The Pencil has none either: its pens
  // are in Home (docs/specs/ribbon-unified.md, item 7)
  const tabOfSelection = inspector && !note ? selectionTab(inspector) : undefined;
  // A Database page's editing (docs/specs/database-editor.md, item 12): the engine's, its
  // selection, definitions and edits, and the commands beyond it. Development's fake page
  // (?fake-database) stands in for it when asked, to look at the panel on made-up tables
  const database = page?.diagram === 'database';
  const fakeDatabase = database ? devDatabase() : undefined;
  const engineEditing = database ? engine?.databaseEditing() : undefined;
  const editing: DatabaseEditing | undefined = fakeDatabase?.editing ?? engineEditing;
  useEditingVersion(editing);
  // The focus and path (docs/specs/database-detail-levels.md): the ribbon and the panel drawn again
  // when they change
  const databaseFocus = database ? engine?.databaseFocus() : undefined;
  const [, setFocusVersion] = useState(0);
  useEffect(
    () =>
      databaseFocus?.watch(() => {
        setFocusVersion((version) => version + 1);
      }),
    [databaseFocus],
  );
  const databaseActions: DatabaseActions = {
    ...(engine ? { duplicate: engine.duplicate, group: engine.groupTables } : {}),
    ...(database ? engine?.databaseGroups() : undefined),
    ...(database && engine
      ? {
          detailOf: engine.detailOf,
          setDetail: engine.setDetail,
          show: engine.showBlock,
          ...(databaseFocus ? { focus: databaseFocus } : {}),
          // One model on several pages (docs/specs/database-model-pages.md, items 3, 9 and 11)
          pagesOf: engine.model.pagesOf,
          showOn: engine.model.showOn,
          relatedCount: () => engine.model.related().length,
          addRelated: engine.model.addRelated,
          deleteFromModel: engine.model.deleteFromModel,
          onView: shell?.model !== undefined && shell.model.id !== page.id,
        }
      : {}),
    ...fakeDatabase?.actions,
  };
  // A Database page's selection tab (item 19), from its selection; the whiteboard's for the rest
  const databaseTab = editing ? databaseTabName(editing.selection()) : undefined;
  // A view's tab named apart from the fixed View tab (docs/specs/database-schemas-views.md)
  const selected = editing?.selection();
  const viewTab =
    selected?.kind === 'view'
      ? editing?.view(selected.key)?.materialized === true
        ? 'Materialized view'
        : 'SQL view'
      : undefined;
  const contextual =
    viewTab ?? databaseTab ?? (tabOfSelection === 'Pen' ? undefined : tabOfSelection);
  // The side panel (item 12): open on a Database page unless closed by its × or Ctrl+., open
  // again by the next selection; its tab, and the field or the column a ribbon button asks for
  const [panelClosed, setPanelClosed] = useState(false);
  const [panelTab, setPanelTab] = useState<DatabasePanelTab>('selection');
  const [panelFocus, setPanelFocus] = useState<PanelFocus | undefined>(undefined);
  const [columnFocus, setColumnFocus] = useState<ColumnFocus | undefined>(undefined);
  const [partFocus, setPartFocus] = useState<PartFocus | undefined>(undefined);
  const databaseSelection = editing ? selectionId(editing.selection()) : undefined;
  const [seenSelection, setSeenSelection] = useState(databaseSelection);

  if (seenSelection !== databaseSelection) {
    setSeenSelection(databaseSelection);

    if (editing && editing.selection().kind !== 'none') {
      setPanelClosed(false);
      setPanelTab('selection');
    }
  }

  const panelShown = database && !hidden && !panelClosed;
  // A column found by the search (docs/specs/database-detail-levels.md, item 16): selected on the
  // board when its table's level shows it, opened in the panel all the same
  const openFound = (table: string, id: number): void => {
    const def = engineEditing?.table(table);
    const column = def?.columns.find((candidate) => candidate.id === id);

    if (def && column && shownColumns(def).includes(column)) {
      engineEditing?.selectColumns(table, [id]);
    }

    openColumn({ table, id });
  };
  const openColumn = (focus: ColumnFocus): void => {
    setPanelClosed(false);
    setPanelTab('selection');
    setColumnFocus(focus);
  };
  // The engine's column to open (Enter, "+", a new column, a double click on a row): the panel
  // shows it, its name selected
  useEffect(
    () =>
      engineEditing?.onFocusColumn((table, id) => {
        setPanelClosed(false);
        setPanelTab('selection');
        setColumnFocus({ table, id });
      }),
    [engineEditing],
  );
  // The engine's index or check to open (Enter, I, a new one): the panel shows it, focused
  useEffect(
    () =>
      engineEditing?.onFocusPart((part) => {
        setPanelClosed(false);
        setPanelTab('selection');
        setPartFocus({ ...part });
      }),
    [engineEditing],
  );
  // The engine's panel field to open (a new view's Query, once its name is kept)
  useEffect(
    () =>
      engineEditing?.onFocusField((field) => {
        setPanelClosed(false);
        setPanelTab('selection');
        setPanelFocus((last) => ({ field, n: (last?.n ?? 0) + 1 }));
      }),
    [engineEditing],
  );
  // The Problems pill or button: the panel's Problems tab, or the panel closed when it shows it
  const toggleProblems = (): void => {
    if (panelShown && panelTab === 'problems') {
      setPanelClosed(true);
    } else {
      setPanelClosed(false);
      setPanelTab('problems');
    }
  };

  useEffect(() => {
    if (shell) {
      document.title =
        page && page.title !== '' && page.title !== shell.title
          ? `${page.title} – ${shell.title}`
          : shell.title;
    }
  }, [shell, page]);

  // The inspector's and the palette's code fetched once the board is shown, so Ctrl+K's first
  // letters reach its field rather than the board's tool keys
  useEffect(() => {
    if (engine) {
      void import('../ui/shell/command-palette.js');
      void import('../ui/shell/inspector-panel.js');
      void import('../ui/shell/selection-bar.js');
      void import('../ui/shell/context-menu.js');
    }
  }, [engine]);

  // Ctrl+K and Ctrl+F open the palette, Ctrl+I shows the inspector, Ctrl+Shift+\\ the tree; Alt+Left and
  // Alt+Right go Back and Forward, Ctrl+Alt+N adds a subpage under the page shown
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase();

      if (event.ctrlKey && !event.altKey && !event.shiftKey && (key === 'k' || key === 'f')) {
        // The note's editor keeps its Ctrl+K, its link (docs/specs/whiteboard-shell.md, item 8)
        // The target may be no element (the window, the document): only an element is in an editor
        if (key === 'k' && event.target instanceof Element && event.target.closest('.cm-editor')) {
          return;
        }

        event.preventDefault();
        setPaletteOpen(true);
      } else if (event.ctrlKey && !event.altKey && !event.shiftKey && key === 'i') {
        if (isTyping(event.target)) {
          return;
        }

        event.preventDefault();
        setInspectorShown((was) => !was);
      } else if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'Backslash') {
        event.preventDefault();
        setListsHidden((was) => !was);
      } else if (event.altKey && !event.ctrlKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        engine?.notebook.back();
      } else if (event.altKey && !event.ctrlKey && event.key === 'ArrowRight') {
        event.preventDefault();
        engine?.notebook.forward();
      } else if (event.ctrlKey && !event.altKey && event.key === '.') {
        // A Database page's side panel closed, or open again (docs/specs/database-editor.md)
        event.preventDefault();
        setPanelClosed((was) => !was);
      } else if (event.ctrlKey && event.altKey && event.code === 'KeyN' && engine) {
        event.preventDefault();
        const shown = engine.shell.get();
        const current = shown.notebook.pages.find((candidate) => candidate.id === shown.page);

        if (current) {
          engine.notebook.addPage(current.section, current.id);
        }
      }
    };

    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [engine]);

  // What the ribbon shows its commands for: a diagram page shows its type's
  // (docs/specs/diagram-pages.md, item 5)
  const kind = ribbonPageOf(page);
  // The page's checks changed: its problems asked again (docs/specs/database-design-checks.md)
  const [checksAsked, setChecksAsked] = useState(0);
  const found = useProblems(page, shell?.save === 'saved', checksAsked);
  // A model's problems on its other pages say on which (docs/specs/database-model-pages.md,
  // item 18)
  const model = shell?.model;
  const checked = useMemo((): PageChecked => {
    const named = (problem: PageProblem): PageProblem => {
      const on = model?.pages.find((one) => one.id === problem.page);
      return on ? { ...problem, message: `${problem.message} (on ${on.title})` } : problem;
    };

    return {
      ...found,
      problems: found.problems.map(named),
      ignored: found.ignored.map(named),
    };
  }, [found, model]);
  const problems = useMemo(() => marked(checked.problems), [checked]);
  // A problem picked: framed here, or its page opened on it
  const pickProblem = (problem: PageProblem): void => {
    if (!engine) {
      return;
    }

    if (problem.page !== undefined && problem.page !== page?.id) {
      engine.model.showProblem(problem.page, problem.bricks);
    } else {
      engine.showProblem(problem.bricks, problem.arrows);
    }

    engine.focus();
  };
  const pageChecks = useMemo(() => checksOf(page?.settings), [page?.settings]);
  const saveChecks = useCallback(
    (next: PageChecks): void => {
      if (page === undefined || engine?.notebook.setPageSettings === undefined) {
        return;
      }

      void engine.notebook
        .setPageSettings(page.id, { ...page.settings, checks: next })
        .then(() => {
          setChecksAsked((was) => was + 1);
        })
        .catch(() => undefined);
    },
    [engine, page],
  );

  // The problems marked on the board, red or amber (docs/specs/diagram-pages.md, items 6 and 9)
  useEffect(() => {
    engine?.setProblems(problems);
  }, [engine, problems]);
  // An inspector's press gives the keyboard back to the board, unless a text is open: it keeps it
  const keyboardBack = (): void => {
    if (engine && engine.selection.editing === undefined) {
      engine.focus();
    }
  };
  // A Pencil's button in Home: the Pen tool on, then its next line's colour, kind or width set
  const setPen = (property: 'color' | 'strokeKind' | 'strokeWidth', value: number): void => {
    if (!engine) {
      return;
    }

    if (engine.shell.get().tool !== 'pencil') {
      engine.closeLibrary();
      engine.setTool('pencil');
    }

    engine.edit(property, value);
  };
  // A note's command: its editor's undo, clipboard, marks, line kinds and blocks; the keyboard
  // stays in the text (the ribbon's buttons do not take it)
  const runNote = (verb: string, detail: string): void => {
    const editor = noteCommands;

    if (!editor) {
      return;
    }

    switch (verb) {
      case 'duplicate':
        editor.duplicate();
        break;
      case 'undo':
        editor.undo();
        break;
      case 'redo':
        editor.redo();
        break;
      case 'cut':
      case 'copy':
        editor.focus();
        // The browser's own cut and copy, through the editor's handlers: the clipboard API
        // has no cut, and would not write the editor's Markdown as it copies it
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        document.execCommand(verb);
        break;
      case 'link':
        editor.link();
        break;
      case 'mark':
        editor.mark(detail as NoteMark);
        break;
      case 'line':
        editor.lineKind(detail as NoteLine);
        break;
      case 'insert':
        editor.insert(detail as NoteBlock);
        break;
      default:
        break;
    }

    editor.focus();
  };

  // Where a page dragged from the lists would land as a card, in the board's area
  const [cardDrop, setCardDrop] = useState<CardDrop | undefined>(undefined);

  // A tool picked in Home or from the fixed bar's tool button
  const chooseTool = (tool: Tool): void => {
    if (!engine) {
      return;
    }

    engine.closeLibrary();
    engine.setTool(tool);

    // On a note, Select gives the keyboard to its text (and the Delete of a stroke selected);
    // the ink's tools leave it to the board's keys, so P, E and V change the tool
    if (kind === 'note' && tool === 'select') {
      noteCommands?.focus();
    } else {
      engine.focus();
    }
  };

  const run = (action: RibbonAction, button?: RibbonCommand): void => {
    if (!engine || !shell) {
      return;
    }

    // The action's name, and its value after a colon for those that carry one
    const [name = '', value = '', detail = ''] = action.split(':');

    // The fixed bar's history and clipboard act on what is shown: a note's are its editor's
    // (docs/specs/ribbon-unified.md, item 2)
    if (note && ['undo', 'redo', 'cut', 'copy', 'duplicate'].includes(name)) {
      runNote(name, '');
      return;
    }

    switch (name) {
      // A note's command, run by its editor (docs/specs/notes.md, item 5)
      case 'note':
        runNote(value, detail);
        break;
      case 'color':
        engine.edit('color', Number(value));
        break;
      case 'style':
        engine.edit(
          `line${value.charAt(0).toUpperCase()}${value.slice(1)}` as Parameters<
            BoardEngine['edit']
          >[0],
          true,
        );
        break;
      case 'pen':
        setPen('strokeKind', STROKE_PEN);
        setPen('color', Number(value));
        break;
      case 'highlighter':
        setPen('strokeKind', STROKE_HIGHLIGHTER);
        setPen('color', Number(value));
        break;
      case 'width':
        setPen('strokeWidth', Number(value));
        break;
      case 'cut':
      case 'copy': {
        const text = action === 'cut' ? engine.cut() : engine.copy();

        if (text !== undefined) {
          void navigator.clipboard.writeText(text).catch(() => undefined);
        }

        break;
      }
      case 'duplicate':
        engine.duplicate();
        break;
      // A Database page's commands (docs/specs/database-editor.md, item 18)
      case 'db':
        if (value === 'group') {
          (databaseActions.group ?? engine.groupTables)();
        } else if (value === 'arrange') {
          engine.arrangeTables();
        } else if (value === 'detail') {
          // Every table of the page at a level (docs/specs/database-detail-levels.md, item 5)
          if (detail === 'full' || detail === 'keys' || detail === 'header') {
            engine.setDetail(undefined, detail);
          }
        } else if (value === 'focus') {
          const focus = engine.databaseFocus();

          if (focus && !focus.press()) {
            focus.end();
          }
        } else if (value === 'problems') {
          toggleProblems();
          return;
        } else if (value === 'addFromModel') {
          engine.model.openPicker(true);
          return;
        } else if (value === 'newView') {
          if (page) {
            engine.notebook.addView(page.id);
          }

          return;
        }

        break;
      case 'image':
        imagePicker?.click();
        return;
      case 'recent':
        if (button?.path !== undefined) {
          command('recent', button.path);
        }

        return;
      case 'toggleLists':
        setListsHidden(!listsHidden);
        break;
      case 'back':
        engine.notebook.back();
        break;
      case 'forward':
        engine.notebook.forward();
        break;
      case 'undo':
        engine.undo();
        break;
      case 'redo':
        engine.redo();
        break;
      case 'library':
        if (shell.library === 'closed') {
          engine.openLibrary('add');
          return;
        }

        engine.closeLibrary();
        break;
      case 'newProject':
        command('new');
        return;
      case 'openProject':
        command('open');
        return;
      case 'saveCopy':
        command('copy');
        return;
      case 'agents':
        setAgentsOpen(!agentsOpen);
        return;
      case 'checkUpdates':
        command('check');
        return;
      case 'installUpdate':
        command('update');
        return;
      case 'zoomOut':
        engine.zoomBy(1 / ZOOM_STEP);
        break;
      case 'zoomIn':
        engine.zoomBy(ZOOM_STEP);
        break;
      case 'zoomActual':
        engine.zoomTo(1);
        break;
      case 'fitAll':
        engine.fitAll();
        break;
      case 'fitSelection':
        engine.zoomToSelection();
        break;
      case 'hideInterface':
        engine.setUiHidden(true);
        break;
    }

    engine.focus();
  };

  // A text found by Ctrl+K: its page opened on it, a column of a table opened in the panel
  const pickFound = (pick: Found): void => {
    if (!engine) {
      return;
    }

    setNoteReveal(pick.words);
    const { brick, column } = pick;
    engine.notebook.find(
      pick.page,
      pick.box,
      brick,
      brick === undefined || column === undefined
        ? undefined
        : () => {
            openFound(`#${String(brick)}`, column);
          },
    );
  };
  // Ctrl+K's commands: every command of a whiteboard, the tools and the actions of the table
  // the ribbon was drawn from, and the project's (docs/specs/whiteboard-shell.md, item 8)
  const paletteCommands = (on: BoardEngine): PaletteCommand[] =>
    [...FIXED, ...RIBBON_COMMANDS, ...recentCommands(project?.recent ?? [])]
      .filter(
        (one) =>
          (one.pages ?? ['whiteboard']).includes(kind) &&
          (one.needs !== 'desktop' || project?.desktop === true),
      )
      .map((one) => {
        const named = /^(.*?) \(([^)]+)\)$/u.exec(one.label);

        return {
          id: one.id,
          label: named?.[1] ?? one.label,
          ...(named?.[2] === undefined ? {} : { keys: named[2] }),
          enabled: one.needs !== 'selection' || on.shell.get().hasSelection,
          run: () => {
            if (one.tool) {
              chooseTool(one.tool);
            } else if (one.action) {
              run(one.action, one);
            }
          },
        };
      });
  // The inspector's presses (the same as the ribbon's selection tab had)
  const inspectorActions = (on: BoardEngine): InspectorActions => ({
    onEdit: (property, value) => {
      on.edit(property, value);
      keyboardBack();
    },
    onMoveToPage: () => {
      on.portalAction('make');
      keyboardBack();
    },
    onLock: () => {
      on.toggleLock();
      keyboardBack();
    },
    onOriginalProportions: () => {
      on.originalProportions();
      keyboardBack();
    },
    onReplaceIcon: () => {
      on.openLibrary('replace');
    },
    onPortal: (action) => {
      on.portalAction(action);
      keyboardBack();
    },
    onDelete: () => {
      on.removeSelected();
      keyboardBack();
    },
    onOrder: (order) => {
      on.stack(order);
      keyboardBack();
    },
    orderable: on.stackable,
    onGroup: (action) => {
      if (action === 'group') {
        on.group();
      } else {
        on.ungroup();
      }

      keyboardBack();
    },
    onDone: on.focus,
  });

  return (
    <main className={hidden ? 'board-page board-page-bare' : 'board-page'}>
      {/* Insert's Image: the file picker it opens, its pictures placed at the view's centre */}
      <input
        ref={setImagePicker}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Image file"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';

          if (engine && files.length > 0) {
            engine.addImages(files);
            engine.focus();
          }
        }}
      />
      <div className="board-body">
        {!hidden && !listsHidden && engine && shell && (
          <PageTree
            notebook={shell.notebook}
            page={shell.page}
            on={{
              ...engine.notebook,
              openPage: (id) => {
                engine.notebook.openPage(id);
              },
              // A title kept in the tree: the keyboard back to the board, its tools' letters with
              // it, as the page's header does
              renamePage: async (id, title) => {
                try {
                  await engine.notebook.renamePage(id, title);
                } finally {
                  engine.focus();
                }
              },
            }}
            save={note ? noteSave : shell.save}
            project={shell.title}
            ready
            desktop={project}
            onRenameProject={engine.rename}
            onCommand={command}
            agentsOpen={agentsOpen}
            onAgents={() => {
              setAgentsOpen(!agentsOpen);
            }}
            onSearch={() => {
              setPaletteOpen(true);
            }}
          />
        )}
        <div className="shell-main">
          {!hidden && engine && shell && (
            <TopBar
              folder={
                shell.notebook.sections.find((section) => section.id === page?.section)?.name ?? ''
              }
              title={page?.title ?? ''}
              treeShown={!listsHidden}
              inspectorShown={inspectorShown}
              canBack={shell.canBack}
              canForward={shell.canForward}
              onTree={() => {
                setListsHidden(!listsHidden);
              }}
              onBack={() => {
                run('back');
              }}
              onForward={() => {
                run('forward');
              }}
              onUndo={() => {
                run('undo');
              }}
              onRedo={() => {
                run('redo');
              }}
              onInspector={() => {
                setInspectorShown(!inspectorShown);
              }}
            />
          )}
          <div className="shell-row">
            <div className="board-area">
              {!hidden && agentsOpen && (
                <AgentsPanel state={agents} onState={setAgents} onClose={closeAgents} />
              )}
              <div
                ref={host}
                className="board-host"
                data-testid="board-host"
                onDragOver={(event) => {
                  setCardDrop(cardDropOf(event, shell?.zoom));
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setCardDrop(undefined);
                  }
                }}
                onDrop={() => {
                  setCardDrop(undefined);
                }}
              />
              {engine && page?.kind === 'diagram' && !hidden && (
                <ProblemsCount
                  problems={problems}
                  open={database ? panelShown && panelTab === 'problems' : problemsOpen}
                  onToggle={() => {
                    if (database) {
                      toggleProblems();
                    } else {
                      setProblemsOpen(!problemsOpen);
                    }
                  }}
                />
              )}
              {/* A diagram page of another type keeps its problems' panel over the board */}
              {engine && page?.kind === 'diagram' && !database && !hidden && problemsOpen && (
                <ProblemsPanel problems={problems} onPick={pickProblem} onClose={closeProblems} />
              )}
              {/* A page of the lists over the board: its card, dashed, where it would land */}
              {cardDrop && !note && (
                <div aria-hidden="true" className="card-drop" style={cardDrop}>
                  <span>Drop: a card of the page here</span>
                </div>
              )}
              {engine && shell && page && note && (
                <NotePage
                  key={page.id}
                  page={page}
                  pages={shell.notebook.pages}
                  pageThumb={engine.pageThumb}
                  reveal={noteReveal}
                  onRename={(title) => engine.notebook.renamePage(page.id, title)}
                  onOpenPage={(id) => {
                    setNoteReveal(undefined);
                    engine.notebook.openPage(id);
                  }}
                  onSave={setNoteSave}
                  onReady={setNoteCommands}
                  inkTool={{
                    // A note takes Select and the Pencil; a board's other tools select
                    tool: shell.tool === 'pencil' ? shell.tool : 'select',
                    color: engine.pencil.settings.color,
                    width: engine.pencil.settings.width,
                    kind: engine.pencil.settings.kind,
                  }}
                />
              )}
              {engine && shell && !hidden && !note && (
                <PageHeader
                  title={page?.title ?? ''}
                  created={page?.created ?? ''}
                  onRename={(title) => {
                    // The title kept: the keyboard back to the board, its tools' letters with it
                    const renamed = engine.notebook.renamePage(shell.page, title);
                    engine.focus();
                    return renamed;
                  }}
                />
              )}
              {/* The icon library (docs/specs/icon-library.md; selection-tab.md, revision 3, item 7):
              a pick placed at the view's centre, or replacing the icon selected, the panel left
              open for the next */}
              {engine && shell && !hidden && !note && shell.library !== 'closed' && (
                <IconLibrary
                  title={shell.library === 'replace' ? 'Replace icon' : 'Icon library'}
                  verb={shell.library === 'replace' ? 'Replace' : 'Place'}
                  onPick={(name) => {
                    if (shell.library === 'replace') {
                      engine.replaceIcon(name);
                    } else {
                      engine.placeIcon(name);
                    }
                  }}
                  onClose={() => {
                    engine.closeLibrary();
                    engine.focus();
                  }}
                />
              )}
              {engine && shell && !note && (
                <ZoomMenu
                  zoom={shell.zoom}
                  hand={shell.tool === 'hand'}
                  hasSelection={shell.hasSelection}
                  uiHidden={shell.uiHidden}
                  onStep={(direction) => {
                    engine.zoomBy(direction > 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
                  }}
                  onZoomTo={engine.zoomTo}
                  onHand={() => {
                    engine.setTool(shell.tool === 'hand' ? 'select' : 'hand');
                  }}
                  onFitAll={engine.fitAll}
                  onFitSelection={engine.zoomToSelection}
                  onToggleUi={() => {
                    engine.setUiHidden(!shell.uiHidden);
                  }}
                  onDone={engine.focus}
                />
              )}
              {/* Part of the board the page cannot read: said, rather than left blurred */}
              {shell?.unreadable && (
                <div className="board-banner" role="alert">
                  <span>
                    Part of the board could not be read. Reload the page; if it stays, the app and
                    the server are not the same version.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      window.location.reload();
                    }}
                  >
                    Reload
                  </button>
                </div>
              )}
              {/* A view's table picker and the question before a delete from the model */}
              {engine && model && page && shell.picker === true && !hidden && (
                <ModelPicker
                  model={model}
                  page={page.id}
                  onAdd={(keys) => {
                    engine.model.place(keys);
                    engine.focus();
                  }}
                  onClose={() => {
                    engine.model.openPicker(false);
                    engine.focus();
                  }}
                />
              )}
              {engine && shell?.modelAsk !== undefined && (
                <ModelAsk
                  message={shell.modelAsk}
                  onAnswer={(yes) => {
                    engine.model.answer(yes);
                    engine.focus();
                  }}
                />
              )}
              {shell?.empty && !hidden && (
                <p className="empty-hint">
                  {page?.diagram === 'database'
                    ? 'The page is empty. Choose Table (T) to place a first table.'
                    : 'An empty whiteboard. Draw with the tools below, paste an image or a text, or press + to insert a picture, an icon or a page card.'}
                </p>
              )}
              {/* Another kind of page, for now (docs/specs/whiteboard-shell.md, item 10) */}
              {engine && shell && !hidden && kind !== 'whiteboard' && (
                <p className="shell-later" role="note">
                  This kind of page comes back with its own rework.
                </p>
              )}
              {engine && shell && !hidden && kind === 'whiteboard' && (
                <>
                  <ToolBar
                    tool={shell.tool}
                    settings={toolSettings ?? engine.toolSettings.get()}
                    onSetting={engine.setToolSetting}
                    onDone={engine.focus}
                  />
                  <Dock
                    tool={shell.tool}
                    shape={(toolSettings ?? engine.toolSettings.get()).shapes.shape}
                    onTool={chooseTool}
                    onImage={() => {
                      run('image');
                    }}
                    onIcons={() => {
                      run('library');
                    }}
                    onDone={engine.focus}
                  />
                  <Suspense fallback={null}>
                    <SelectionBar
                      engine={engine}
                      state={inspector ?? undefined}
                      textEditing={shell.textEditing ?? false}
                    />
                  </Suspense>
                </>
              )}
              {engine && shell?.contextMenu && !hidden && (
                <Suspense fallback={null}>
                  <ContextMenu
                    engine={engine}
                    at={shell.contextMenu}
                    state={inspector ?? undefined}
                  />
                </Suspense>
              )}
              {children}
            </div>
            {/* The inspector (docs/specs/whiteboard-shell.md, item 5), loaded on first use */}
            {engine && shell && !hidden && inspectorShown && kind === 'whiteboard' && (
              <Suspense fallback={null}>
                <InspectorPanel
                  key={contextual}
                  selection={inspector}
                  page={page}
                  notebook={shell.notebook}
                  onFrame={(frame) => {
                    engine.showBlock(frame.key);
                  }}
                  onOpenPage={(id) => {
                    engine.notebook.openPage(id);
                  }}
                  {...inspectorActions(engine)}
                />
              </Suspense>
            )}
            {/* A Database page's side panel, beside the board: the canvas narrower, its centre kept */}
            {engine && panelShown && (
              <Suspense fallback={null}>
                <DatabasePanel
                  editing={editing}
                  actions={databaseActions}
                  checked={checked}
                  checks={pageChecks}
                  onChecks={saveChecks}
                  onPickProblem={pickProblem}
                  tab={panelTab}
                  onTab={setPanelTab}
                  onClose={() => {
                    setPanelClosed(true);
                    engine.focus();
                  }}
                  focusColumn={columnFocus}
                  focusPart={partFocus}
                  focus={panelFocus}
                  onFolded={() => {
                    engine.focus();
                  }}
                />
              </Suspense>
            )}
          </div>
        </div>
      </div>
      {/* Ctrl+K (docs/specs/whiteboard-shell.md, item 8), loaded on first use */}
      {engine && shell && paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            notebook={shell.notebook}
            page={shell.page}
            commands={paletteCommands(engine)}
            pageTitle={(id) =>
              shell.notebook.pages.find((candidate) => candidate.id === id)?.title ?? ''
            }
            onOpenPage={(id) => {
              engine.notebook.openPage(id);
            }}
            onPick={pickFound}
            onClose={() => {
              setPaletteOpen(false);
              engine.focus();
            }}
          />
        </Suspense>
      )}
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
