// The field of a remark (docs/specs/one-simple-app.md, item 27): that of a text with links (board/run-field.ts), with
// the "@" list and the web addresses a text of the board has (board/typed-links.ts). Enter sends, Shift with it starts
// a line.
import { useEffect, useImperativeHandle, useRef, type ReactElement, type Ref } from 'react';
import { splitRuns, writeLink } from '@applied/contracts/rich-text';
import type { RemarksHost } from '../../board/remark-pins.js';
import { makeRunField, pasted, type RunField } from '../../board/run-field.js';
import { addressAt, askedAt, pastedLink, TypedLinks } from '../../board/typed-links.js';

/** What the thread asks of its field: what is typed in it, and that it is sent. */
export interface RemarkFieldHandle {
  text: () => string;
  send: () => void;
}

// A text pasted with its links, its formulas as they are typed: a remark draws none
const linksOnly = (text: string): string =>
  splitRuns(text)
    .map((part) =>
      typeof part === 'string'
        ? part
        : part.link
          ? writeLink(part.link, part.id, part.text)
          : part.text,
    )
    .join('');

/**
 * RemarkField
 *
 * Args:    ref: its handle; board: what the engine lends the remarks; host: where the "@" list is drawn; label: its name,
 *          said in it while it is empty; value: what it opens with; onSend: called with what is typed, whether it was
 *          saved: it is then emptied; onWritten: whether something is typed; onEscape: Escape, the list being closed
 * Returns: the field, the keyboard in it
 */
export function RemarkField({
  ref,
  board,
  host,
  label,
  value,
  onSend,
  onWritten,
  onEscape,
}: {
  ref: Ref<RemarkFieldHandle>;
  board: RemarksHost;
  host: HTMLElement | null;
  label: string;
  value: string;
  onSend: (text: string) => Promise<boolean>;
  onWritten: (written: boolean) => void;
  onEscape: () => void;
}): ReactElement {
  const room = useRef<HTMLDivElement>(null);
  const field = useRef<RunField>(null);
  const sending = useRef(false);
  const calls = useRef({ onSend, onWritten, onEscape });
  const text = (): string => field.current?.value.trim() ?? '';
  const send = (): void => {
    const said = text();

    if (said === '' || sending.current) {
      return;
    }

    sending.current = true;
    void calls.current.onSend(said).then((done) => {
      sending.current = false;

      if (done && field.current) {
        field.current.value = '';
        field.current.dispatchEvent(new Event('input'));
      }
    });
  };
  const sent = useRef(send);

  useEffect(() => {
    calls.current = { onSend, onWritten, onEscape };
    sent.current = send;
  });
  useImperativeHandle(ref, () => ({ text, send }));

  // The field is a plain element, made once: it writes itself, as the board's own does
  useEffect(() => {
    const made = makeRunField();
    const links = new TypedLinks();
    links.pages = { page: () => board.page().id, pages: board.pages, written: () => undefined };
    let last = value;
    const put = (start: number, end: number, words: string): void => {
      made.value = made.value.slice(0, start) + words + made.value.slice(end);
      made.setSelectionRange(start + words.length, start + words.length);
      made.dispatchEvent(new Event('input'));
    };

    made.className = 'remark-field';
    made.setAttribute('aria-label', label);
    made.dataset['label'] = label;
    made.value = value;
    made.toggleAttribute('data-empty', value === '');
    made.addEventListener('input', () => {
      const now = made.value;
      const caret = made.selectionStart;
      const asked = askedAt(now, caret);
      made.toggleAttribute('data-empty', now === '');
      calls.current.onWritten(now.trim() !== '');

      if (asked === undefined) {
        links.close();
      } else if (host && (links.at === asked || (now[caret - 1] === '@' && now !== last))) {
        links.at = asked;
        links.show(host, now.slice(asked + 1, caret), made.rectAt(asked), (link) => {
          put(asked, made.selectionStart, `${link} `);
        });
      }

      const typed = /\s/u.test(now[caret - 1] ?? '') && now.length > last.length;
      const address = typed ? addressAt(now, caret - 1) : undefined;
      last = now;

      if (address) {
        const after = caret - address.end;
        put(address.start, address.end, address.link);
        made.setSelectionRange(made.selectionStart + after, made.selectionStart + after);
      }
    });
    made.addEventListener('keydown', (event) => {
      if (event.isComposing) {
        return;
      }

      if (!event.ctrlKey && !event.metaKey && links.key(event)) {
        event.preventDefault();
        event.stopPropagation();
      } else if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sent.current();
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        calls.current.onEscape();
      }
    });
    made.onPasted = (data) => {
      const [start, end] = [made.selectionStart, made.selectionEnd];
      const link = pastedLink(data, made.value.slice(start, end));

      if (link instanceof Promise) {
        const was = made.value;
        void link.then((words) => {
          if (made.value === was) {
            put(start, end, words);
          }
        });
      } else {
        put(start, end, link ?? linksOnly(pasted(data)));
      }

      return true;
    };
    field.current = made;
    room.current?.append(made);
    made.focus({ preventScroll: true });
    made.setSelectionRange(value.length, value.length);
    calls.current.onWritten(value !== '');

    return () => {
      links.close();
      made.remove();
      field.current = null;
    };
    // Made again only for another text: its key says so
  }, [board, host, label, value]);

  return <div ref={room} className="remark-field-room" />;
}
