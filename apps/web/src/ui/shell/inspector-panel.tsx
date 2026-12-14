// The whiteboard shell's inspector (docs/specs/whiteboard-shell.md, item 5): the panel on the
// window's right. With nothing selected it shows the page: its kind and title, its folder, dates,
// objects and the pages its cards lead to, then "On this page", the frames in order, a press
// flying to one. With a selection it shows every setting of the ribbon's selection tab, the same
// Inspector drawn one setting a row (layout "panel"), so its logic and its names stay one. It is
// loaded on first use, outside the first script (React.lazy). While icons are inserted it shows the
// Insert mode instead (docs/specs/icon-sets.md, insert-panel.tsx), the icon library inside it.
import type { ReactElement } from 'react';
import type { Notebook, NotebookPage } from '../../api/notebook.js';
import type { ShownInspector } from '../../board/inspector-state.js';
import { Inspector, selectionTab, type InspectorActions } from '../inspector.js';
import { PageIcon } from '../page-icon.js';
import { InsertPanel, type InsertPanelProps } from './insert-panel.js';
import { pageInfo, type PageFacts } from './page-info.js';
import { BrickIcon, FrameIcon, SelectionIcon } from './panel-icons.js';
import './inspector-panel.css';

/**
 * PanelFrame
 *
 * Usage:  a frame of the page as "On this page" lists it: its brick's key (as the engine names
 * bricks, for engine.showBlock) and its title.
 */
export interface PanelFrame {
  key: string;
  title: string;
}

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
}

/**
 * selectionHead
 *
 * Args:    state: what is selected
 * Returns: the panel's heading for it and its kind on the right: "3 objects" and "Selection" for
 *          several, the brick's name (else its kind) and its kind ("Shape", "Arrow") for one, "Pen"
 *          and "Next stroke" while the Pencil is held
 */
export function selectionHead(state: ShownInspector): { name: string; kind: string } {
  if ('kind' in state && state.kind === 'pencil') {
    return { name: 'Pen', kind: 'Next stroke' };
  }

  const tab = selectionTab(state);

  if (state.count > 1) {
    return {
      name: `${String(state.count)} objects`,
      kind: tab === 'Group' ? 'Group' : 'Selection',
    };
  }

  const name = 'name' in state ? state.name?.split('\n')[0]?.trim() : undefined;
  return { name: name === undefined || name === '' ? tab : name, kind: tab };
}

/**
 * InspectorPanel
 *
 * Args:    see InspectorPanelProps
 * Returns: the aside named "Inspector": the Insert mode while icons are inserted, else the
 *          selection's settings, or the page's facts and frames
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
  ...actions
}: InspectorPanelProps): ReactElement {
  if (insert) {
    return (
      <aside aria-label="Inspector" className="shell-inspector shell-inspector-insert">
        <InsertPanel {...insert} />
      </aside>
    );
  }

  if (selection) {
    const head = selectionHead(selection);
    const several = 'count' in selection && selection.count > 1;

    return (
      <aside aria-label="Inspector" className="shell-inspector">
        <div className="shell-insp-head">
          {several ? <SelectionIcon /> : <BrickIcon />}
          <h2 className="shell-insp-name">{head.name}</h2>
          <span className="shell-insp-kind">{head.kind}</span>
        </div>
        <Inspector state={selection} layout="panel" {...actions} />
      </aside>
    );
  }

  const info = page ? pageInfo(page, notebook, facts, now()) : undefined;
  const empty = facts.objects === 0;

  return (
    <aside aria-label="Inspector" className="shell-inspector">
      {info && (
        <>
          <div className="shell-insp-head">
            <PageIcon size={15} />
            <h2 className="shell-insp-name">{info.title === '' ? 'Untitled' : info.title}</h2>
            <span className="shell-insp-kind">{info.kind}</span>
          </div>
          <section aria-label="Page" className="shell-insp-block">
            <span className="shell-insp-label">Page</span>
            <dl className="shell-insp-facts">
              {info.rows.map((row) => (
                <div key={row.label} className="shell-insp-fact">
                  <dt>{row.label}</dt>
                  <dd>
                    {row.pages && onOpenPage
                      ? row.pages.map((target, index) => (
                          <span key={target.id}>
                            {index > 0 && ', '}
                            <button
                              type="button"
                              className="shell-insp-link"
                              onClick={() => {
                                onOpenPage(target.id);
                              }}
                            >
                              {target.title}
                            </button>
                          </span>
                        ))
                      : row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <hr className="shell-insp-line" />
          {empty ? (
            <p className="shell-insp-muted">Nothing on this page yet.</p>
          ) : (
            frames &&
            frames.length > 0 && (
              <section aria-label="On this page" className="shell-insp-block">
                <span className="shell-insp-label">On this page</span>
                <ol className="shell-insp-frames">
                  {frames.map((frame, index) => (
                    <li key={frame.key}>
                      <button
                        type="button"
                        className="shell-insp-frame"
                        title={`Zoom to ${frame.title === '' ? 'the frame' : frame.title}`}
                        onClick={() => {
                          onFrame?.(frame);
                        }}
                      >
                        <span className="shell-insp-frame-index">{index + 1}</span>
                        <FrameIcon />
                        <span className="shell-insp-frame-title">
                          {frame.title === '' ? 'Frame' : frame.title}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )
          )}
          {(empty || (frames && frames.length > 0)) && <hr className="shell-insp-line" />}
        </>
      )}
      <p className="shell-insp-muted">Select something to see its properties here.</p>
    </aside>
  );
}
