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
  type ComponentType,
  type ReactElement,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { fetchDescription, type BoardDescription } from '../api/client.js';
import {
  fetchProject,
  makeProject,
  projectCommand,
  type ProjectCommand,
  type ProjectInfo,
} from '../api/project.js';
import { fetchAgents, type AgentsState } from '../api/agents.js';
import type { InspectorActions } from '../ui/inspector/index.js';
import { selectionTab } from '../ui/inspector/selection-tab.js';
import { chosenName } from '../ui/inspector/chosen-name.js';
import { RemarkSlot } from '../ui/remarks/remark-slot.js';
import { PageTree, treeSearch } from '../ui/shell/page-tree.js';
import { pagePath } from '../ui/shell/page-tree-rows.js';
import { TopBar } from '../ui/shell/top-bar.js';
import { PlayContext } from '../ui/inspector/play-context.js';
import { Dock } from '../ui/shell/dock.js';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import type { RibbonAction, RibbonCommand } from '../ui/shell/commands.js';
import type { Pick as Found } from '../ui/found-text.js';
import { loadedOnce } from '../ui/loaded.js';
import { LayersFoot } from '../ui/shell/layers-foot.js';
import { TryColourContext } from '../ui/inspector/try-colour.js';
import { loadZoomMenu, ZoomMenu } from '../ui/zoom-menu.js';
import type { BoardPlay } from './board-play.js';
import { CARD_SIZE, startBoard, ZOOM_STEP, type BoardEngine } from './board-engine.js';
import { settingsOf, type Notebook } from '../api/notebook.js';
import { probe } from '../session/probe.js';
import { PageDesignContext, type PageDesign } from '../ui/page-design.js';
import { loadProjectMenu } from '../ui/shell/project-menu.js';
import type { CardDrop } from './card-drop.js';
import { isDark } from './page-look.js';
import type { VariableSection } from '../api/lines.js';
import type { NotebookPage } from '../api/notebook.js';
import { draggedPage, PAGE_DRAG_TYPE } from './notebook.js';
import type { ShownInspector } from './inspector-state.js';
import type { PrefabState } from './prefab-actions.js';
import type { ShellState, Tool } from './shell-store.js';
import { boardSections } from './lines.js';
import { keyOf } from './live-layer.js';
import { boardVariables } from './variables.js';
import {
  isVariablesPage,
  keepVariablesPage,
  keptVariablesPage,
  lastVariablesPage,
  variablesPages,
} from './variables-home.js';

// The shell's inspector and Ctrl+K's palette, loaded on first use, so the first script does not
// grow (docs/specs/whiteboard-shell.md, Technical requirements)
const InspectorPanel = lazy(() =>
  import('../ui/shell/inspector-panel.js').then((module) => ({ default: module.InspectorPanel })),
);
// A variables page (docs/specs/variables-pages.md): a whiteboard's first script does not carry it.
// A project that has one fetches it once the board is idle, and it is drawn in the very render
// that opens it (loaded.ts): a page of 1 000 lines within 200 ms, not about 400 ms behind
// React.lazy's fallback, which it keeps 300 ms even when the code is there
const variablesCode = loadedOnce(() =>
  import('../ui/variables-page/variables-page.js').then((module) => module.VariablesPage),
);
// The tile of a page being dragged over the board
const cardDropTile = loadedOnce(() =>
  import('./card-drop.js').then((module) => module.CardDropTile),
);
// The blocks that calculate (docs/specs/formulas.md, step 3): their editor and their marks come with the
// first one, or as a text opens; a board without a formula fetches nothing more
const blocksCode = loadedOnce(() =>
  import('../ui/blocks/block-layer.js').then((module) => module.BlockLayer),
);
const FormulaSection = lazy(() =>
  import('../ui/blocks/formula-section.js').then((module) => ({ default: module.FormulaSection })),
);
const NewProjectDialog = lazy(() =>
  import('../ui/new-project.js').then((module) => ({ default: module.NewProjectDialog })),
);
// The agents' panel, loaded as it is opened
const AgentsPanel = lazy(() =>
  import('../ui/agents-panel.js').then((module) => ({ default: module.AgentsPanel })),
);
const ColoursSection = lazy(() =>
  import('../ui/inspector/colours-section.js').then((module) => ({
    default: module.ColoursSection,
  })),
);
const PageSettingsSections = lazy(() =>
  import('../ui/inspector/page-settings.js').then((module) => ({
    default: module.PageSettingsSections,
  })),
);
const palette = loadedOnce(
  () => import('../ui/shell/command-list.js').then((module) => module.CommandList),
  null,
  {
    into: '.palette-field input',
    close: ({ onClose }) => {
      onClose();
    },
  },
);
// The context menu, fetched once the board is shown, outside the first script: the first
// right-click comes later
const ContextMenu = lazy(() =>
  import('../ui/shell/context-menu.js').then((module) => ({ default: module.ContextMenu })),
);
// The bars above the screens, fetched as the board is shown, outside the first script. Not by
// React.lazy: React spaces out what it reveals, and this one, which shows nothing yet, would hold back
// the inspector, whose arrival moves the board's middle
const screenBars = loadedOnce(() =>
  import('../ui/screens/screen-bars.js').then((module) => module.ScreenBars),
);
// What is written and dragged on a database page (docs/specs/database-diagram.md, items 5 to 11), over its
// board; not by React.lazy either, for the same reason
const databaseLayer = loadedOnce(() =>
  import('../ui/database/database-layer.js').then((module) => module.DatabaseLayer),
);
// The settings of the tool in use, over the dock: fetched as the board is shown, Select having none
const toolBar = loadedOnce(() =>
  import('../ui/shell/tool-bar.js').then((module) => module.ToolBar),
);
// The bar beside what is chosen, fetched with the first object chosen
const objectBar = loadedOnce(() =>
  import('../ui/object-bar/object-bar.js').then((module) => module.ObjectBar),
);
// Where the inspector's being shown is remembered
const INSPECTOR_KEY = 'applied.panel';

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

// How long "Opening the example…" stays when no window comes to replace it: the app could not make
// it, and has said why in its own dialog
const OPENING_EXAMPLE_MS = 30_000;

const defaultDependencies: BoardPageDependencies = {
  loadBoard: fetchDescription,
  startBoard,
  loadProject: fetchProject,
  sendCommand: projectCommand,
};

/**
 * BoardPage
 *
 * Args:    dependencies: what the page calls; Stats: the stats overlay, to show it
 * Returns: the page
 */
export function BoardPage({
  dependencies = defaultDependencies,
  Stats,
}: {
  dependencies?: BoardPageDependencies;
  Stats?: ComponentType<{ engine: BoardEngine }> | undefined;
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

      probe.engine = engine;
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
      {Stats && engine && <Stats engine={engine} />}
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

// The calculation in hand, placed by a press on a whiteboard (docs/specs/formulas.md, item 28)
function useInHand(engine: BoardEngine | undefined): VariableSection | undefined {
  return useSyncExternalStore(engine?.blocks.subscribe ?? nothing, () => engine?.blocks.inHand());
}

// The prefabs' list, the selection's part and the notice, from the engine's store
// (docs/specs/variables-and-prefabs.md)
function usePrefabs(engine: BoardEngine | undefined): PrefabState | undefined {
  return useSyncExternalStore(engine?.prefabs.subscribe ?? nothing, () => engine?.prefabs.state);
}

// The card a drag over the board would make, centred on the pointer, sized at the zoom, as the
// page's tile (docs/specs/page-cards-tile.md); none for a drag that is not a page of the lists
// (docs/specs/ribbon-unified.md, item 12), nor for the page shown or the project's first page,
// which make no card
function cardDropOf(
  event: DragEvent<HTMLElement>,
  zoom: number | undefined,
  notebook: Notebook | undefined,
  shown: number | undefined,
): CardDrop | undefined {
  const types = [...event.dataTransfer.types];

  if (!types.includes(PAGE_DRAG_TYPE)) {
    return undefined;
  }

  const id = draggedPage(types);
  const page = id === undefined ? undefined : notebook?.pages.find((one) => one.id === id);

  if (page && (page.id === shown || page.region <= 0)) {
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
    scale,
    name: page?.title,
    kind: page?.kind ?? 'whiteboard',
    fill: notebook?.sections.find((section) => section.id === page?.section)?.colour ?? 0,
  };
}

// The layer of the blocks that calculate, drawn while one is typed or the project has some
function BlockSlot({
  engine,
  hidden,
  page = 0,
  pages = [],
}: {
  engine: BoardEngine;
  hidden: boolean;
  page: number | undefined;
  pages: readonly NotebookPage[] | undefined;
}): ReactElement | null {
  const { blocks } = engine;
  const draft = useSyncExternalStore(blocks.subscribe, blocks.get);
  const some = useSyncExternalStore(subscribeVariables, hasBlocks);
  // A box selected alone may be given a title (docs/specs/formulas-for-people.md, item 47)
  const box = useSyncExternalStore(engine.inspector.subscribe, () => {
    const key = blocks.selected();
    return key !== undefined && blocks.titleIn(key) !== undefined;
  });

  useEffect(() => {
    blocks.loadedBy(blocksCode.load);
  }, [blocks]);

  return draft || some || box ? (
    <blocksCode.Slot engine={engine} hidden={hidden} page={page} pages={pages} />
  ) : null;
}

const subscribeVariables = (listener: () => void): (() => void) =>
  boardVariables.subscribe(listener);
const hasBlocks = (): boolean =>
  boardVariables.all().some((line) => line.blocks !== undefined || line.watches !== undefined);

// Whether the project has a number, a formula or a test, which an object may show or follow
const hasNumbers = (): boolean =>
  boardVariables.all().some(({ kind }) => kind === 'number' || kind === 'test');

// The page's frame (docs/specs/notebook.md, Key functionality 6): the title bar, the ribbon (its
// fixed tabs, and the selection's tab while something is selected), the notebook's lists, then
// the page: the board, the zoom menu, the hint of an empty board. The interface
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
  const prefabs = usePrefabs(engine);
  const inHand = useInHand(engine);
  const calculates = useSyncExternalStore(subscribeVariables, hasNumbers);
  const sections = useSyncExternalStore(boardSections.subscribe, boardSections.get);
  const calculations = useMemo(() => sections.filter(({ calculation }) => calculation), [sections]);
  const linesInHand = useSyncExternalStore(engine?.blocks.subscribe ?? nothing, () =>
    engine?.blocks.inHandWords(),
  );
  const inHandWords =
    linesInHand ?? prefabs?.list?.prefabs.find(({ id }) => id === prefabs.placing)?.name;
  // The inspector shown beside the board, remembered (docs/specs/whiteboard-shell.md, item 1)
  const [inspectorShown, setInspectorShown] = useState(
    () => window.localStorage.getItem(INSPECTOR_KEY) === 'shown',
  );
  useEffect(() => {
    window.localStorage.setItem(INSPECTOR_KEY, inspectorShown ? 'shown' : 'hidden');
    // What the two modes kept, and the panel when it was shown first
    window.localStorage.removeItem('applied.mode');
    window.localStorage.removeItem('applied.inspector');
  }, [inspectorShown]);
  // Ctrl+K's palette open (item 8)
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Each tool's settings, for the tool's bar (item 4)
  const toolSettings = useSyncExternalStore(engine?.toolSettings.subscribe ?? nothing, () =>
    engine?.toolSettings.get(),
  );
  // The notebook's lists hidden to give the page the window (docs/specs/notebook.md, item 6)
  const [listsHidden, setListsHidden] = useState(false);
  // The tree's search (docs/specs/layers-and-modes.md, item 16): how many times it was asked for
  // since it was closed, so asking again selects its words; 0 while it is closed
  const [searching, setSearching] = useState(0);
  // Insert's Image's file picker (docs/specs/ribbon-tools.md)
  // Its element is kept in state, not a ref: Ctrl+K's commands, made during the render, open it
  // once run, and React's rules forbid a ref anywhere a render's function may reach
  const [imagePicker, setImagePicker] = useState<HTMLInputElement | null>(null);
  // What the desktop app offers of the project (docs/specs/notebook.md, step 4)
  const [project, setProject] = useState<ProjectInfo | undefined>(undefined);
  // What agents may do, and File › Agents' panel open (docs/specs/mcp.md)
  const [agents, setAgents] = useState<AgentsState | undefined>(undefined);
  const [agentsOpen, setAgentsOpen] = useState(false);
  // No variables page to open: making one offered (docs/specs/variables-pages.md, item 15)
  const [offerVariables, setOfferVariables] = useState(false);
  const [openingExample, setOpeningExample] = useState(false);

  useEffect(() => {
    if (!openingExample) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setOpeningExample(false);
    }, OPENING_EXAMPLE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [openingExample]);
  const closeAgents = useCallback(() => {
    setAgentsOpen(false);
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

  const [naming, setNaming] = useState(false);

  // A command handed to the app; a recent project taken off the list, the list read again
  const command = (name: ProjectCommand, path?: string): void => {
    // Named, and what it starts from chosen, before the app asks where its file goes
    if (name === 'new') {
      setNaming(true);
      return;
    }

    // Made the first time, which takes a few seconds: said until the window loads it
    if (name === 'example') {
      setOpeningExample(true);
    }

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
  // A variables page covers the board's area with its lines, its inspector in the inspector's place
  const variablesPage = page?.kind === 'variables';
  // A database page: a board whose shapes give way to tables (docs/specs/database-diagram.md)
  const database = page?.kind === 'database';
  const projectKey = shell?.title ?? '';
  // The variables page last used (docs/specs/variables-pages.md, items 15 and 16)
  const lastVariables = shell
    ? lastVariablesPage(shell.notebook, keptVariablesPage(projectKey))
    : undefined;

  // The whiteboard shown last, where the lines of a variables page are put
  const lastBoard = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (page && isVariablesPage(page)) {
      keepVariablesPage(projectKey, page.id);
    } else if (page) {
      lastBoard.current = page.id;
    }
  }, [page, projectKey]);

  // The variables page's code loaded while the board is idle, when the project has one
  const hasVariables = lastVariables !== undefined;

  useEffect(() => {
    // Not in a test's document without idle callbacks
    if (!hasVariables || typeof requestIdleCallback !== 'function') {
      return undefined;
    }

    const idle = requestIdleCallback(
      () => {
        void variablesCode.load();
      },
      { timeout: 4000 },
    );
    return () => {
      cancelIdleCallback(idle);
    };
  }, [hasVariables]);

  // The inspector's "All variables…": the variables page last used opened, or making one offered
  const openVariables = useCallback(() => {
    if (lastVariables) {
      engine?.notebook.openPage(lastVariables.id);
    } else {
      setOfferVariables(true);
    }
  }, [engine, lastVariables]);
  const makeVariablesPage = (): void => {
    setOfferVariables(false);
    const first = shell?.notebook.sections[0];

    if (first) {
      engine?.notebook.addPage(first.id, undefined, {
        kind: 'variables',
        title: 'Variables',
        first: true,
      });
    }
  };
  // The page's own colours and text styles, for the inspector's pickers and Text section
  // (docs/specs/page-settings.md)
  const design = useMemo<PageDesign>(
    () => ({
      title: page?.title ?? '',
      colours: page?.colours ?? [],
      textStyles: page?.textStyles ?? [],
      applyTextStyle: (style) => {
        engine?.applyTextStyle(style);
      },
      page: page?.id,
      variables: engine?.variables,
      watch: engine?.onObjects,
      openVariables,
      variablesPages: shell ? variablesPages(shell.notebook) : [],
      lastVariables: lastVariables?.id,
    }),
    [page, engine, openVariables, shell, lastVariables],
  );
  // What floats on a dark page without a ground of its own is written in white
  const dark = page?.background ? isDark(page.background >>> 8) : false;
  const hidden = shell?.uiHidden ?? false;
  // The Pencil has no selection's tab: its pens are in Home (docs/specs/ribbon-unified.md, item 7)
  const tabOfSelection = inspector ? selectionTab(inspector) : undefined;
  const contextual = tabOfSelection === 'Pen' ? undefined : tabOfSelection;
  // Insert (docs/specs/icon-sets.md) shows the inspector while it is open, even one hidden, which
  // is hidden again on its close: the panel's being shown is not remembered for it
  const inserting = shell !== undefined && shell.library !== 'closed';
  const panelShown = inspectorShown || inserting;

  useEffect(() => {
    if (shell) {
      document.title =
        page && page.title !== '' && page.title !== shell.title
          ? `${page.title} – ${shell.title}`
          : shell.title;
    }
  }, [shell, page]);

  // The inspector's, the palette's and the search's code fetched once the board is shown, so the
  // first letters after Ctrl+K or Ctrl+F reach their field rather than the board's tool keys
  useEffect(() => {
    if (engine) {
      void palette.load();
      void import('../ui/shell/inspector-panel.js');
      void import('../ui/shell/context-menu.js');
      void treeSearch.load();
      void loadProjectMenu();
      void loadZoomMenu();
      void cardDropTile.load();
    }
  }, [engine]);

  // Ctrl+K opens the palette, Ctrl+F the tree's search, Ctrl+I shows the inspector, Ctrl+Shift+\\
  // the tree; Alt+Left and Alt+Right go Back
  // and Forward, Ctrl+Alt+N adds a subpage under the page shown
  const openSearch = useCallback(() => {
    setListsHidden(false);
    setSearching((times) => times + 1);
  }, []);
  // The tree hidden or shown: its search does not outlive it
  const toggleTree = useCallback(() => {
    setSearching(0);
    setListsHidden((was) => !was);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase();

      if (event.ctrlKey && !event.altKey && !event.shiftKey && key === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      } else if (event.ctrlKey && !event.altKey && !event.shiftKey && key === 'f') {
        event.preventDefault();
        openSearch();
      } else if (event.ctrlKey && !event.altKey && !event.shiftKey && key === 'i') {
        if (isTyping(event.target)) {
          return;
        }

        event.preventDefault();

        // The panel shown only for Insert: hidden again with it
        if (engine && engine.shell.get().library !== 'closed') {
          engine.closeLibrary();
          setInspectorShown(false);
        } else {
          setInspectorShown((was) => !was);
        }
      } else if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'Backslash') {
        event.preventDefault();
        toggleTree();
      } else if (event.altKey && !event.ctrlKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        engine?.notebook.back();
      } else if (event.altKey && !event.ctrlKey && event.key === 'ArrowRight') {
        event.preventDefault();
        engine?.notebook.forward();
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
  }, [engine, openSearch, toggleTree]);

  // Ctrl+Z and Ctrl+Y while the keyboard is in a panel (a picker, a menu, a field just applied): the
  // board's, as over the board itself. A text being typed keeps the browser's own undo: a field is
  // being typed in from its first letter to Enter or to its being left. Heard before the fields, which
  // keep their keys from the board
  useEffect(() => {
    if (!engine) {
      return undefined;
    }

    let typedIn: EventTarget | null = null;
    const onInput = (event: Event): void => {
      // A slider or a box ticked writes no text: the browser has nothing of it to undo
      const { target } = event;
      const ticked =
        target instanceof HTMLInputElement &&
        ['range', 'checkbox', 'radio', 'color'].includes(target.type);
      typedIn = ticked ? null : target;
    };
    const onLeave = (): void => {
      typedIn = null;
    };
    const onUndo = (event: KeyboardEvent): void => {
      if (event.key === 'Enter') {
        typedIn = null;
        return;
      }

      const key = event.key.toLowerCase();

      if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== 'z' && key !== 'y')) {
        return;
      }

      const { target } = event;

      if (
        !(target instanceof HTMLElement) ||
        target instanceof HTMLCanvasElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable ||
        target === typedIn ||
        // A variables page's grid asks for it itself, after what Escape just gave up
        target.dataset['ownUndo'] !== undefined ||
        engine.play.get().playing
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (key === 'z' && !event.shiftKey) {
        engine.undo();
      } else {
        engine.redo();
      }
    };

    window.addEventListener('input', onInput, true);
    window.addEventListener('focusout', onLeave, true);
    window.addEventListener('keydown', onUndo, true);

    return () => {
      window.removeEventListener('input', onInput, true);
      window.removeEventListener('focusout', onLeave, true);
      window.removeEventListener('keydown', onUndo, true);
    };
  }, [engine]);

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
  // Where a page dragged from the lists would land as a card, in the board's area
  const [cardDrop, setCardDrop] = useState<CardDrop | undefined>(undefined);

  // A tool picked in Home or from the fixed bar's tool button
  const chooseTool = (tool: Tool): void => {
    if (!engine) {
      return;
    }

    engine.closeLibrary();
    engine.setTool(tool);
    engine.focus();
  };

  const run = (action: RibbonAction, button?: RibbonCommand): void => {
    if (!engine || !shell) {
      return;
    }

    // The action's name, and its value after a colon for those that carry one
    const [name = '', value = ''] = action.split(':');

    switch (name) {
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
      case 'tidy':
        void engine.tidy();
        break;
      case 'image':
        imagePicker?.click();
        return;
      case 'table':
        engine.addTable();
        return;
      case 'recent':
        if (button?.path !== undefined) {
          command('recent', button.path);
        }

        return;
      case 'toggleLists':
        toggleTree();
        break;
      case 'play':
        engine.play.start();
        break;
      case 'togglePanel':
        setInspectorShown(!inspectorShown);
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
      case 'shortcuts':
        void import('../ui/shell/shortcuts-open.js').then(({ openShortcuts }) => openShortcuts());
        return;
      case 'hideInterface':
        engine.setUiHidden(true);
        break;
    }

    engine.focus();
  };

  // What Ctrl+K or the tree's search found: its page opened on it
  const pickFound = (pick: Found): void => {
    if (pick.variable === undefined) {
      engine?.notebook.find(pick.page, pick.box, pick.object, pick.column);
    } else {
      engine?.blocks.go(pick.variable);
    }

    // It is nowhere but in a panel
    if (pick.line) {
      setInspectorShown(true);
    }
  };
  // The inspector hidden or shown, from its header or from the top bar
  const toggleInspector = (): void => {
    if (engine && inserting) {
      engine.closeLibrary();
      setInspectorShown(false);
    } else {
      setInspectorShown(!inspectorShown);
    }
  };
  // In the top bar, and over the board while the interface is hidden: it is what shows it again
  const zoomMenu = engine && shell && (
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
  );
  // A command picked in Ctrl+K's palette
  const runCommand = (one: RibbonCommand): void => {
    if (one.tool) {
      chooseTool(one.tool);
    } else if (one.action) {
      run(one.action, one);
    }
  };
  // The inspector's presses (the same as the ribbon's selection tab had)
  const inspectorActions = (on: BoardEngine): InspectorActions => ({
    onEdit: (property, value) => {
      on.edit(property, value);
      keyboardBack();
    },
    onEditEach: (property, of) => {
      on.editEach(property, of);
      keyboardBack();
    },
    onStyle: (change) => {
      on.restyle(change);

      // A gradient's stop or a list's grip moved by the arrows keeps them
      if (!(document.activeElement instanceof HTMLButtonElement)) {
        keyboardBack();
      }
    },
    onPainted: (edit) => {
      on.editPainted(edit);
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
    onPictureFill: (file) => {
      on.fillWithPicture(file);
      keyboardBack();
    },
    onCrop: () => {
      on.cropPicture();
    },
    onReplaceIcon: () => {
      on.openLibrary('replace');
    },
    onAlign: (edge) => {
      on.align(edge);
      keyboardBack();
    },
    onDistribute: (axis) => {
      on.distribute(axis);
      keyboardBack();
    },
    onTidy: () => {
      void on.tidy();
      keyboardBack();
    },
    onCopyLink: () => {
      void navigator.clipboard.writeText(on.objectLink() ?? '').catch(() => undefined);
      keyboardBack();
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
              // A title written in the tree, or left as it was: the keyboard back to the board at once,
              // its tools' letters with it, as the page's header does
              renamePage: (id, title) => {
                engine.focus();
                return engine.notebook.renamePage(id, title);
              },
            }}
            save={shell.save}
            project={shell.title}
            ready
            desktop={project}
            onRenameProject={engine.rename}
            onCommand={command}
            agentsOpen={agentsOpen}
            onAgents={() => {
              setAgentsOpen(!agentsOpen);
            }}
            onHide={toggleTree}
            searching={searching}
            onSearch={openSearch}
            onSearchClose={() => {
              setSearching(0);
              engine.focus();
            }}
            onPick={pickFound}
            layers={
              variablesPage ? undefined : (
                <LayersFoot engine={engine} page={shell.page} saves={shell.saves} />
              )
            }
          />
        )}
        <div className="shell-main">
          {!hidden && engine && shell && (
            <TopBar
              {...pagePath(shell.notebook, shell.page)}
              onOpenPage={(id) => {
                engine.notebook.openPage(id);
              }}
              treeShown={!listsHidden}
              inspectorShown={panelShown}
              canBack={shell.canBack}
              onTree={toggleTree}
              onBack={() => {
                run('back');
              }}
              onUndo={() => {
                run('undo');
              }}
              onInspector={toggleInspector}
              zoom={zoomMenu}
            />
          )}
          <div className="board-area" data-dark={dark || undefined}>
            {!hidden && agentsOpen && (
              <Suspense fallback={null}>
                <AgentsPanel state={agents} onState={setAgents} onClose={closeAgents} />
              </Suspense>
            )}
            {!hidden && offerVariables && (
              <div className="board-notice board-offer" role="alertdialog" aria-label="Variables">
                <span>This project has no variables page yet.</span>
                <button type="button" onClick={makeVariablesPage}>
                  Make one
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOfferVariables(false);
                    engine?.focus();
                  }}
                >
                  Cancel
                </button>
              </div>
            )}
            <div
              ref={host}
              className="board-host"
              data-testid="board-host"
              onDragOver={(event) => {
                setCardDrop(cardDropOf(event, shell?.zoom, shell?.notebook, shell?.page));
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
            {engine && shell && page && variablesPage && !hidden && (
              <variablesCode.Slot
                key={page.id}
                page={page}
                pages={shell.notebook.pages}
                actions={engine.lines}
                onUndo={engine.undo}
                onRedo={engine.redo}
                panel={{ shown: panelShown, onHide: toggleInspector }}
                onGoLine={(id) => {
                  engine.blocks.go(id);
                }}
                hand={{
                  section: inHand,
                  take: (section) => {
                    engine.prefabs.startPlacing(undefined);
                    engine.blocks.startPlacing(section);
                  },
                  takeLines: (lines, move) => {
                    const boards = shell.notebook.pages.filter((one) => !isVariablesPage(one));
                    const board = boards.find(({ id }) => id === lastBoard.current) ?? boards[0];

                    if (board) {
                      engine.prefabs.startPlacing(undefined);
                      engine.blocks.startTaking(lines, move);
                      engine.notebook.openPage(board.id);
                    }
                  },
                }}
                prefabs={{
                  list: prefabs?.list,
                  placing: prefabs?.placing,
                  onGo: (prefab) => {
                    engine.prefabs.goTo(prefab);
                  },
                  onPlace: (prefab) => {
                    engine.blocks.startPlacing(undefined);
                    engine.prefabs.startPlacing(prefab);
                  },
                }}
                onSelectUses={(uses) => {
                  // Their page opened, the view flown to them and they selected there
                  engine.notebook.find(uses.page, uses.box, uses.bricks.map(keyOf));
                }}
              />
            )}
            {/* A page of the lists over the board: its card's tile where it would land */}
            {cardDrop && <cardDropTile.Slot drop={cardDrop} />}
            {/* The bars above the screens (docs/specs/one-simple-app.md, C) */}
            {engine && !hidden && !variablesPage && (
              <WithPlay late={engine.play}>
                {(play) => play && <screenBars.Slot board={engine.screens} play={play} />}
              </WithPlay>
            )}
            {engine && !hidden && !variablesPage && (
              <RemarkSlot board={engine.screens} play={engine.play} page={shell?.page} />
            )}
            {/* The blocks that calculate (docs/specs/formulas.md, step 3): none over a
                variables page, whose engine sleeps, so that no loop follows the board's view there */}
            {engine && (
              <BlockSlot
                engine={engine}
                hidden={hidden || variablesPage}
                page={shell?.page}
                pages={shell?.notebook.pages}
              />
            )}
            {database && shell?.desk && !hidden && <databaseLayer.Slot desk={shell.desk} />}
            {hidden && zoomMenu}
            {/* What is chosen has its bar beside it (docs/specs/one-simple-app.md, item 5), the panel
                saying the same when it is open */}
            {engine && shell && inspector && !hidden && !variablesPage && !panelShown && (
              <PageDesignContext value={design}>
                <objectBar.Slot
                  engine={engine}
                  desk={database ? shell.desk : undefined}
                  actions={inspectorActions(engine)}
                  onSettings={toggleInspector}
                />
              </PageDesignContext>
            )}
            {/* Part of the board the page cannot read: said, rather than left blurred */}
            {shell?.unreadable && (
              <div className="board-banner" role="alert">
                <span>
                  Part of the board could not be read. Reload the page; if it stays, the app and the
                  server are not the same version.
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
            {shell?.empty && !hidden && !variablesPage && (
              <p className="empty-hint">
                {database
                  ? 'An empty database. Click anywhere and write: the name of a table, Enter, then its columns. Tab goes on with a table linked to it.'
                  : 'An empty whiteboard. Click anywhere and write: a few words make a box, a question makes a note, "Motor = 140 g" makes a value.'}
              </p>
            )}
            {engine && shell && !hidden && !variablesPage && (
              <>
                <PageDesignContext value={design}>
                  <toolBar.Slot
                    tool={shell.tool}
                    settings={toolSettings ?? engine.toolSettings.get()}
                    onSetting={engine.setToolSetting}
                    onDone={engine.focus}
                  />
                </PageDesignContext>
                <Dock
                  tool={shell.tool}
                  database={database}
                  shape={(toolSettings ?? engine.toolSettings.get()).shapes.shape}
                  onTool={chooseTool}
                  onImage={() => {
                    run('image');
                  }}
                  onTable={
                    database
                      ? undefined
                      : () => {
                          run('table');
                        }
                  }
                  onIcons={() => {
                    engine.openLibrary('add');
                  }}
                  onDone={engine.focus}
                />
              </>
            )}
            {engine && shell?.contextMenu && !hidden && (
              <Suspense fallback={null}>
                <ContextMenu
                  engine={engine}
                  at={shell.contextMenu}
                  state={inspector ?? undefined}
                  rulers={shell.rulers}
                />
              </Suspense>
            )}
            {/* What a press places, taken in hand on a variables page */}
            {inHandWords !== undefined && !variablesPage && !inserting && (
              <p className="board-notice" role="status">
                {inHandWords} in hand: press where it goes. Escape puts it down.
              </p>
            )}
            {openingExample && (
              <p className="board-notice" role="status">
                Opening the example…
              </p>
            )}
            {prefabs?.notice !== undefined && (
              <p className="board-notice" role="status">
                {prefabs.notice}
              </p>
            )}
            {children}
          </div>
        </div>
        {/* The inspector (docs/specs/whiteboard-shell.md, item 5), loaded on first use; Insert
            (docs/specs/icon-sets.md) shown in it while icons are inserted, kept as they are placed
            and selected, so its tab and search stay */}
        {engine && shell && !hidden && panelShown && !variablesPage && (
          <Suspense fallback={null}>
            <PageDesignContext value={design}>
              <TryColourContext value={engine.tryColour}>
                <WithPlay late={engine.play}>
                  {(play) => (
                    <PlayContext value={play}>
                      <InspectorPanel
                        key={inserting ? 'insert' : contextual}
                        pageSettings={
                          page && (
                            <PageSettingsSections
                              key={page.id}
                              settings={settingsOf(page)}
                              set={(settings) => {
                                engine.notebook.setSettings(page.id, settings);
                              }}
                              light={database}
                              agents={agents?.mode}
                              onAgents={() => {
                                setAgentsOpen(!agentsOpen);
                              }}
                              colours={<ColoursSection />}
                            />
                          )
                        }
                        insert={
                          inserting
                            ? {
                                mode: shell.library === 'replace' ? 'replace' : 'add',
                                onPick: (name) => {
                                  if (shell.library === 'replace') {
                                    engine.replaceIcon(name);
                                  } else {
                                    engine.placeIcon(name);
                                  }
                                },
                                onBack: () => {
                                  engine.prefabs.startPlacing(undefined);
                                  engine.blocks.startPlacing(undefined);
                                  engine.closeLibrary();
                                  engine.focus();
                                },
                                prefabs: {
                                  list: prefabs?.list,
                                  placing: prefabs?.placing,
                                  onPick: (prefab) => {
                                    engine.blocks.startPlacing(undefined);
                                    engine.prefabs.startPlacing(prefab);
                                  },
                                  calculations: {
                                    list: calculations,
                                    placing: inHand?.id,
                                    onPick: (section) => {
                                      engine.prefabs.startPlacing(undefined);
                                      engine.blocks.startPlacing(section);
                                    },
                                  },
                                },
                              }
                            : undefined
                        }
                        prefab={
                          prefabs?.info && prefabs.info.role !== 'none'
                            ? {
                                info: prefabs.info,
                                onGoToOriginal: () => {
                                  engine.prefabs.goToOriginal();
                                },
                                onGiveBack: (field) => {
                                  engine.prefabs.giveBack(field);
                                },
                                onPush: () => {
                                  void engine.prefabs.push();
                                },
                                onDetach: () => {
                                  void engine.prefabs.detach();
                                },
                                onVariant: (property, value) => {
                                  void engine.prefabs.chooseVariant(property, value);
                                },
                                onChange: (prefab, change) => {
                                  void engine.prefabs.change(prefab, change);
                                },
                                onAddVariant: () => {
                                  void engine.prefabs.addVariant();
                                },
                              }
                            : undefined
                        }
                        onHide={toggleInspector}
                        hiddenCount={shell.hidden}
                        onShowHidden={() => {
                          engine.showHidden();
                          engine.focus();
                        }}
                        selection={inspector}
                        about={chosenName([...engine.selection.selected], (key) =>
                          engine.editor.keyNow(key),
                        )}
                        desk={database ? shell.desk : undefined}
                        selectionColours={<ColoursSection selection />}
                        formula={
                          // Waited for alone: the inspector stays, and the board beside it with it
                          (calculates || engine.blocks.selected() !== undefined) && (
                            <Suspense fallback={null}>
                              <FormulaSection
                                desk={engine.blocks}
                                pages={shell.notebook.pages}
                                page={shell.page}
                                onUses={(uses) => {
                                  engine.notebook.find(uses.page, uses.box, uses.bricks.map(keyOf));
                                }}
                              />
                            </Suspense>
                          )
                        }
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
                    </PlayContext>
                  )}
                </WithPlay>
              </TryColourContext>
            </PageDesignContext>
          </Suspense>
        )}
      </div>
      {naming && (
        <Suspense fallback={null}>
          <NewProjectDialog
            onMake={(name, pages) => {
              void makeProject(name, pages).catch(() => undefined);
            }}
            onClose={() => {
              setNaming(false);
              engine?.focus();
            }}
          />
        </Suspense>
      )}
      {/* Ctrl+K (docs/specs/whiteboard-shell.md, item 8), loaded on first use */}
      {engine && shell && paletteOpen && (
        <palette.Slot
          notebook={shell.notebook}
          page={shell.page}
          recent={project?.recent ?? []}
          desktop={project?.desktop === true}
          selected={shell.hasSelection}
          onCommand={runCommand}
          chosen={
            inspector && !variablesPage
              ? {
                  of: {
                    state: inspector,
                    actions: inspectorActions(engine),
                    links: engine.play.get().selected,
                  },
                  desk: database ? shell.desk : undefined,
                }
              : undefined
          }
          onSettings={() => {
            setInspectorShown(true);
          }}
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

// What needs the Play itself, drawn again once its code is there (late-play.ts)
function WithPlay({
  late,
  children,
}: {
  late: BoardEngine['play'];
  children: (play: BoardPlay | undefined) => ReactNode;
}): ReactNode {
  return children(useSyncExternalStore(late.subscribe, late.now));
}
