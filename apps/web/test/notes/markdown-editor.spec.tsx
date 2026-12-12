// @vitest-environment jsdom
// The editor of a note as its page drives it (docs/specs/notes.md, functionality 3 to 5): the
// starting text shown, each change heard, the ribbon's commands (marks, line kinds, blocks,
// reveal, undo) and what they tell as pressed, a page link drawn with its page's title and opening
// it, a whiteboard's card drawn from its page, and Ctrl+F left to the project's search.
import { EditorView } from '@codemirror/view';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  MarkdownEditor,
  type NoteCommands,
  type NotePage,
  type PageCard,
} from '../../src/notes/MarkdownEditor.js';

const PAGES: readonly NotePage[] = [
  { id: 1, title: 'Plan', kind: 'whiteboard' },
  { id: 2, title: 'Thermodynamics', kind: 'note' },
];

const CARDS: Readonly<Record<number, PageCard>> = {
  1: { title: 'Plan', kind: 'whiteboard', thumb: 'data:image/png;base64,AAAA' },
  2: { title: 'Thermodynamics', kind: 'note', excerpt: 'First law' },
};

const pageCard = (id: number): PageCard | undefined => CARDS[id];

// The editor shown with this text; its commands, its changes and the pages it opened
function editor(
  text: string,
  pages: readonly NotePage[] = PAGES,
): {
  commands: NoteCommands;
  changes: string[];
  opened: number[];
  host: HTMLElement;
} {
  const changes: string[] = [];
  const opened: number[] = [];
  const given: { commands?: NoteCommands } = {};
  const { container } = render(
    <MarkdownEditor
      text={text}
      onChange={(next) => changes.push(next)}
      onReady={(ready) => {
        given.commands = ready;
      }}
      pages={pages}
      onOpenPage={(id) => opened.push(id)}
      pageCard={pageCard}
      uploadImage={() => Promise.resolve('/v1/images/1')}
    />,
  );
  if (given.commands === undefined) {
    throw new Error('The editor gave no commands');
  }

  return { commands: given.commands, changes, opened, host: container };
}

// jsdom lays nothing out: CodeMirror's measures of text ranges read empty boxes
beforeAll(() => {
  const empty = (): DOMRect => new DOMRect(0, 0, 0, 0);
  Range.prototype.getBoundingClientRect = empty;
  Range.prototype.getClientRects = (): DOMRectList => Object.assign([], { item: () => null });
});

afterEach(() => {
  cleanup();
});

describe('MarkdownEditor', () => {
  it('shows its text and gives the ribbon its commands', () => {
    const { commands, changes, host } = editor('First law');
    expect(host.querySelector('.cm-content')?.textContent).toContain('First law');

    act(() => {
      expect(commands.reveal('law')).toBe(true);
      commands.mark('bold');
    });
    expect(changes.at(-1)).toBe('First **law**');
    expect([...commands.active().marks]).toEqual(['bold']);

    act(() => {
      commands.lineKind('h1');
    });
    expect(changes.at(-1)).toBe('# First **law**');
    expect(commands.active().lineKind).toBe('h1');

    act(() => {
      commands.undo();
    });
    expect(changes.at(-1)).toBe('First **law**');
  });

  it('finds words with their accents and case ignored, and nothing when they are absent', () => {
    const { commands } = editor('Une chaleur élevée');
    act(() => {
      expect(commands.reveal('ELEVEE')).toBe(true);
      expect(commands.reveal('froid')).toBe(false);
    });
  });

  it('inserts the ribbon’s blocks under the line', () => {
    const { commands, changes } = editor('Intro');
    act(() => {
      commands.insert('divider');
    });
    expect(changes.at(-1)).toBe('Intro\n---\n');
    act(() => {
      commands.lineKind('task');
    });
    expect(commands.active().lineKind).toBe('task');
  });

  it('keeps a blank line between a quote and a callout inserted under it', () => {
    const { commands, changes } = editor('> Quoted');
    act(() => {
      commands.insert('callout');
    });
    expect(changes.at(-1)).toBe('> Quoted\n\n> [!TIP] ');
  });

  it('says there is no whiteboard yet, and takes "![[" away when its hint is picked', () => {
    const { commands, changes } = editor('Intro', [
      { id: 2, title: 'Thermodynamics', kind: 'note' },
    ]);
    act(() => {
      commands.insert('whiteboard');
    });
    expect(changes.at(-1)).toBe('Intro\n![[');
    expect(document.body.textContent).toContain('No whiteboard in this project yet');

    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    });
    expect(changes.at(-1)).toBe('Intro\n');
    expect(document.body.textContent).not.toContain('No whiteboard in this project yet');
  });

  it("closes a link's bubble with Escape before it picks the block", () => {
    const { host } = editor('See [the site](https://example.com) here');
    const editorDom = host.querySelector<HTMLElement>('.cm-editor');
    const view = editorDom ? EditorView.findFromDOM(editorDom) : null;
    // The cursor put in the link's words, as a click would
    act(() => {
      view?.dispatch({ selection: { anchor: 8 } });
    });
    expect(document.querySelector('.cm-link-bubble')).not.toBeNull();

    const escape = (): void => {
      act(() => {
        host
          .querySelector('.cm-content')
          ?.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          );
      });
    };
    escape();
    expect(document.querySelector('.cm-link-bubble')).toBeNull();
    expect(host.querySelector('.cm-block-picked')).toBeNull();
  });

  it("draws a page link with its page's title and opens the page on a click", () => {
    const { host, opened } = editor('See [old title](page:2) and ![Plan](page:1)\n\nmore');
    const link = host.querySelector<HTMLElement>('.cm-page-link');
    expect(link?.textContent).toContain('Thermodynamics');
    const card = host.querySelector<HTMLElement>('.cm-page-card');
    expect(card?.querySelector('img')?.getAttribute('src')).toBe(CARDS[1]?.thumb);
    expect(card?.textContent).toContain('Plan');

    act(() => {
      link?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      card?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(opened).toEqual([2, 1]);
  });

  it('leaves Ctrl+F to the project and opens its own find bar with Ctrl+H', () => {
    const { host } = editor('Some words');
    const content = host.querySelector<HTMLElement>('.cm-content');
    const find = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true });
    const preventDefault = vi.spyOn(find, 'preventDefault');
    act(() => {
      content?.dispatchEvent(find);
    });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(host.querySelector('.cm-find-bar')).toBeNull();

    act(() => {
      content?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true }),
      );
    });
    expect(host.querySelector('.cm-find-bar')).not.toBeNull();
  });
});
