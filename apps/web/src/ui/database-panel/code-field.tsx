// A code field of the Database panel (docs/specs/database-routines.md, item 18): a function's
// body, a trigger's condition, a partitioning's expression, a policy's Using and With check. Plain
// text in a monospaced font, as tall as its text up to a limit, Tab writing two spaces; saved when
// it loses focus or after a pause of a second, each save one undo step. No highlighting, no
// completion: the rules never parse what it holds.
import { useEffect, useRef, useState, type ReactElement } from 'react';

/** The pause after which what is typed is saved, in milliseconds. */
export const CODE_PAUSE_MS = 1000;

/**
 * CodeField
 *
 * Args:    label: its name, shown above it; value: what is saved; onCommit: the new text, called
 *          when it is kept (a pause, or blur) and differs; rows: its least height in lines;
 *          placeholder: shown when empty
 * Returns: the labelled text area
 */
export function CodeField({
  label,
  value,
  onCommit,
  rows = 2,
  placeholder,
}: {
  label: string;
  value: string;
  onCommit: (text: string) => void;
  rows?: number;
  placeholder?: string;
}): ReactElement {
  // The text being written; undefined while the field shows the saved value
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ draft, value, onCommit });
  const shown = draft ?? value;

  const commit = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const { draft: text, value: saved, onCommit: save } = latest.current;

    if (text !== undefined && text !== saved) {
      save(text);
    }

    setDraft(undefined);
  };

  // What a pause's timer saves: the last render's draft, value and callback
  useEffect(() => {
    latest.current = { draft, value, onCommit };
  });

  // A pending pause saved when the field goes away (another selection)
  useEffect(
    () => () => {
      if (timer.current !== undefined) {
        window.clearTimeout(timer.current);
        const { draft: text, value: saved, onCommit: save } = latest.current;

        if (text !== undefined && text !== saved) {
          save(text);
        }
      }
    },
    [],
  );

  const lines = Math.min(Math.max(shown.split('\n').length, rows), 24);

  return (
    <label className="dbp-field">
      <span className="dbp-label">{label}</span>
      <textarea
        className="dbp-input dbp-code"
        value={shown}
        rows={lines}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => {
          setDraft(event.target.value);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(commit, CODE_PAUSE_MS);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          // Tab writes two spaces; Escape puts the saved text back
          if (event.key === 'Tab' && !event.shiftKey) {
            event.preventDefault();
            const area = event.currentTarget;
            const { selectionStart: from, selectionEnd: to } = area;
            const next = `${shown.slice(0, from)}  ${shown.slice(to)}`;
            setDraft(next);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(commit, CODE_PAUSE_MS);
            window.requestAnimationFrame(() => {
              area.selectionStart = from + 2;
              area.selectionEnd = from + 2;
            });
          } else if (event.key === 'Escape') {
            event.preventDefault();
            window.clearTimeout(timer.current);
            timer.current = undefined;
            setDraft(undefined);
          }
        }}
      />
    </label>
  );
}
