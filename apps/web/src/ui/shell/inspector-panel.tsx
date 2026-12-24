// The whiteboard shell's inspector (docs/specs/whiteboard-shell.md, item 5): the panel on the
// window's right. With nothing selected it shows the page: its kind and title, its folder, dates,
// objects and the pages its cards lead to, then "On this page", the frames in order, a press
// flying to one (inspector/page.tsx). With a selection it shows the inspector of its kind
// (inspector/, docs/specs/inspector-figma.md). It is
// loaded on first use, outside the first script (React.lazy). While icons are inserted it shows the
// Insert mode instead (docs/specs/icon-sets.md, insert-panel.tsx), the icon library inside it.
import { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { Notebook, NotebookPage } from '../../api/notebook.js';
import type { ShownInspector } from '../../board/inspector-state.js';
import type { DatabaseDesk } from '../../database/editing/desk.js';
import { Inspector, selectionHead, type InspectorActions } from '../inspector/index.js';
import { usePageAsked } from '../inspector/database/open-line.js';
import { PagePanel, type PanelFrame } from '../inspector/page.js';
import { PrefabSection, type PrefabSectionProps } from '../inspector/prefab-section.js';
import { loadedOnce } from '../loaded.js';
import { InsertPanel, type InsertPanelProps } from './insert-panel.js';
import type { PageFacts } from './page-info.js';
import './inspector-panel.css';

// A database page's panels, fetched with the first of them
const databasePanel = loadedOnce(() =>
  import('../inspector/database/panel.js').then((module) => module.DatabasePanel),
);
const databasePage = loadedOnce(() =>
  import('../inspector/database/page.js').then((module) => module.DatabasePageSections),
);
const nothing = (): (() => void) => () => undefined;

export { selectionHead };
export type { PanelFrame };

/**
 * InspectorPanelProps
 *
 * Usage:  the panel's props: the Inspector's actions, unchanged, plus
 *   - selection: what is selected (engine.inspector.get()), null or undefined for none
 *   - page, notebook: the page shown and the project's sections and pages
 *   - facts: what the engine knows beyond the notebook (edited, objects, linksTo), each optional
 *   - frames: the page's frames in order, none to leave "On this page" out
 *   - onFrame: a frame pressed (to fly to it); onOpenPage: a page of Links to pressed
 *   - now: the time now, for "Today, 10:42" (a fixed one in the tests)
 *   - insert: the Insert mode's props while icons are inserted, which it then shows instead
 *   - pageSettings: the page's settings' sections (docs/specs/page-settings.md)
 *   - selectionColours: the Colours section of the selection (docs/specs/variables-and-prefabs.md,
 *     item 16)
 *   - formula: the selection's formula (docs/specs/formulas.md, step 3)
 *   - hiddenCount, onShowHidden: how many objects of the page are hidden, and "Show all" pressed
 *   - onHide: the header's button that hides the panel pressed
 *   - prefab: the Prefab section's props (docs/specs/variables-and-prefabs.md), shown above the
 *     selection's inspector when the brick selected is a copy or an original
 *   - desk: a database page's, whose tables, columns, enums, types and relations have their own panels
 *     (docs/specs/database-diagram.md, item 8)
 */
export interface InspectorPanelProps extends InspectorActions {
  selection: ShownInspector | null | undefined;
  page: NotebookPage | undefined;
  notebook: Notebook;
  facts?: PageFacts;
  frames?: readonly PanelFrame[] | undefined;
  onFrame?: (frame: PanelFrame) => void;
  onOpenPage?: (id: number) => void;
  now?: () => Date;
  insert?: InsertPanelProps | undefined;
  pageSettings?: ReactNode;
  selectionColours?: ReactNode;
  formula?: ReactNode;
  hiddenCount?: number;
  onShowHidden?: () => void;
  onHide?: (() => void) | undefined;
  prefab?: PrefabSectionProps | undefined;
  desk?: DatabaseDesk | undefined;
}

// "40 tables, 6 types", the types left out when there are none
const holdsOf = (tables: number, types: number): string => {
  const said = (count: number, one: string): string =>
    `${String(count)} ${one}${count === 1 ? '' : 's'}`;
  return types === 0 ? said(tables, 'table') : `${said(tables, 'table')}, ${said(types, 'type')}`;
};

/**
 * InspectorPanel
 *
 * Args:    see InspectorPanelProps
 * Returns: the aside named "Inspector": the Insert mode while icons are inserted, else the
 *          selection's inspector (ui/inspector/), or the page's panel
 */
export function InspectorPanel({
  selection,
  page,
  notebook,
  facts = {},
  frames,
  onFrame,
  onOpenPage,
  now = () => new Date(),
  insert,
  pageSettings,
  selectionColours,
  formula,
  hiddenCount,
  onShowHidden,
  onHide,
  prefab,
  desk,
  ...actions
}: InspectorPanelProps): ReactElement {
  const database = useSyncExternalStore(desk?.subscribe ?? nothing, () => desk?.get());

  usePageAsked(desk, selection !== null && selection !== undefined);

  // There before the first table is selected
  useEffect(() => {
    if (desk) {
      void databasePanel.load();
      void databasePage.load();
    }
  }, [desk]);

  if (insert) {
    return (
      <aside aria-label="Inspector" className="shell-inspector shell-inspector-insert">
        <InsertPanel {...insert} />
      </aside>
    );
  }

  const holds = database && holdsOf(database.model.tables.size, database.model.types.size);

  return (
    <aside aria-label="Inspector" className="shell-inspector">
      {selection && desk && database && (database.target || database.several > 0) ? (
        <databasePanel.Slot
          desk={desk}
          state={database}
          selection={selection}
          actions={actions}
          onHide={onHide}
        />
      ) : selection ? (
        <Inspector
          state={selection}
          onHide={onHide}
          colours={selectionColours}
          formula={formula}
          prefab={prefab && <PrefabSection {...prefab} />}
          prefabInUse={prefab?.info !== undefined && prefab.info.role !== 'none'}
          {...actions}
        />
      ) : (
        <PagePanel
          page={page}
          notebook={notebook}
          facts={holds === undefined ? facts : { ...facts, holds }}
          frames={frames}
          onFrame={onFrame}
          onOpenPage={onOpenPage}
          now={now()}
          settings={
            <>
              {desk && database && <databasePage.Slot desk={desk} state={database} />}
              {pageSettings}
            </>
          }
          hiddenCount={hiddenCount}
          onShowHidden={onShowHidden}
          onHide={onHide}
        />
      )}
    </aside>
  );
}
