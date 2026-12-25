// The inspector of a database page opened for the tests over a real desk (test/database/open-desk.ts): a page made by a
// draft, one of its objects selected or none, and what a test does with the panel: a text written, a press.
import { useSyncExternalStore, type ReactElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { NotebookPage } from '../../src/api/notebook.js';
import type { EditChange } from '../../src/board/board-editor.js';
import type { ShownInspector } from '../../src/board/inspector-state.js';
import type { DatabaseDraft } from '../../src/database/draft.js';
// Fetched by the panel as it opens: here already, so that no test waits for it on a busy computer
import '../../src/ui/inspector/database/page.js';
import '../../src/ui/inspector/database/panel.js';
import { InspectorPanel } from '../../src/ui/shell/inspector-panel.js';
import { askAll } from './ask-settings.js';
import { opened, type OpenDesk } from '../database/open-desk.js';

// The page the desk is on
const PAGE: NotebookPage = {
  id: 1,
  section: 1,
  parent: 0,
  ord: 0,
  title: 'Libraries',
  created: '2026-12-01T10:00:00.000Z',
  region: 0,
  view: null,
  kind: 'database',
};
const ONE = { count: 1, locked: false } as unknown as ShownInspector;

// The panel as the board shows it: of what is selected, else of the page
function Panel({ page, selection }: { page: OpenDesk; selection: ShownInspector }): ReactElement {
  const { target, several } = useSyncExternalStore(page.desk.subscribe, page.desk.get);

  return (
    <InspectorPanel
      selection={target || several > 0 ? selection : null}
      desk={page.desk}
      page={PAGE}
      notebook={{ sections: [], pages: [] }}
      onEdit={vi.fn()}
      onMoveToPage={vi.fn()}
      onDelete={vi.fn()}
      onOrder={vi.fn()}
      orderable={() => ({ front: true, forward: true, backward: true, back: true })}
      onDone={vi.fn()}
    />
  );
}

// A page made by a draft, one of its objects selected or none, and its panel
export async function shown(
  make: ((draft: DatabaseDraft) => string | undefined) | EditChange,
  selection = ONE,
  all = true,
): Promise<OpenDesk> {
  // jsdom lays nothing out, and has no scrolling
  Element.prototype.scrollIntoView = vi.fn();
  const page = await opened();
  let key: string | undefined;

  if (typeof make === 'function') {
    page.desk.edit((draft) => {
      key = make(draft);
      return true;
    });
  } else {
    page.history.apply([make]);
    key = 'ref' in make ? make.ref : undefined;
  }

  page.selection.selectOnly(key === undefined ? [] : [key]);
  render(<Panel page={page} selection={selection} />);
  await screen.findByRole('heading', { level: 2 });

  // Every section, those that say nothing yet too: settings.spec.tsx tells which are there at first
  if (all) {
    askAll();
  }

  return page;
}

export const write = (name: string, text: string, key = 'Enter'): void => {
  const field = screen.getByRole<HTMLInputElement>('textbox', { name });
  act(() => {
    field.focus();
  });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key });
};
export const press = (role: string, name: string | RegExp): void => {
  fireEvent.click(screen.getByRole(role, { name }));
};
