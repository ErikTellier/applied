// The page's panel, when nothing is selected (docs/specs/inspector-figma.md, item 3; the canvas's
// "Page"): its head (its icon, title and kind), its facts (Folder, Created, then what the engine
// knows: Edited, Objects, Links to), the sections docs/specs/page-settings.md adds (the
// `settings` slot, between the facts and the list), then "On this page", the frames in order, a
// press flying to one.
import type { ReactElement, ReactNode } from 'react';
import type { Notebook, NotebookPage } from '../../api/notebook.js';
import { PageIcon } from '../page-icon.js';
import { pageInfo, type PageFacts } from '../shell/page-info.js';
import { FrameIcon } from '../shell/panel-icons.js';
import { Section } from './controls.js';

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
 * PagePanel
 *
 * Args:
 *   - page, notebook: the page shown and the project's sections and pages
 *   - facts:      what the engine knows beyond the notebook (edited, objects, linksTo)
 *   - frames:     the page's frames in order, none to leave "On this page" out
 *   - onFrame:    a frame pressed; onOpenPage: a page of Links to pressed
 *   - now:        the time now, for "Today, 10:42"
 *   - settings:   the page's settings' sections (docs/specs/page-settings.md), drawn after its facts
 *
 * Returns: the page's head, facts, settings and frames, then the hint to select something
 */
export function PagePanel({
  page,
  notebook,
  facts,
  frames,
  onFrame,
  onOpenPage,
  now,
  settings,
}: {
  page: NotebookPage | undefined;
  notebook: Notebook;
  facts: PageFacts;
  frames?: readonly PanelFrame[] | undefined;
  onFrame?: ((frame: PanelFrame) => void) | undefined;
  onOpenPage?: ((id: number) => void) | undefined;
  now: Date;
  settings?: ReactNode;
}): ReactElement {
  const info = page ? pageInfo(page, notebook, facts, now) : undefined;
  const empty = facts.objects === 0;

  return (
    <>
      {info && (
        <>
          <div className="shell-insp-head">
            <PageIcon size={16} />
            <h2 className="shell-insp-name">{info.title === '' ? 'Untitled' : info.title}</h2>
            <span className="shell-insp-kind">{info.kind}</span>
          </div>
          <Section label="Page">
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
          </Section>
          {settings}
          {empty ? (
            <Section>
              <p className="shell-insp-muted">Nothing on this page yet.</p>
            </Section>
          ) : (
            frames &&
            frames.length > 0 && (
              <Section title="On this page">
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
              </Section>
            )
          )}
        </>
      )}
      <p className="shell-insp-muted shell-insp-hint">
        Select something to see its properties here.
      </p>
    </>
  );
}
