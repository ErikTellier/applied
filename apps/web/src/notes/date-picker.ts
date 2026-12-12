// The picker of a note's date pill (docs/specs/notes.md, functionality 3): another day picked
// from a calendar field or a near day, the date removed, or written as text; it writes the day in
// place of the one clicked. Drawn over the page rather than in the editor, which would cut it off.
import type { EditorView } from '@codemirror/view';
import { addDays, dayKey, dayOf } from './dates.js';

/**
 * openDatePicker
 *
 * Args:    view: the editor; pill: the pill clicked; date: its day, YYYY-MM-DD
 * Returns: nothing: the picker is shown under the pill, and closes on a pick, Escape or a press
 *          outside
 * Purpose: a date pill's click
 */
export function openDatePicker(view: EditorView, pill: HTMLElement, date: string): void {
  document.querySelector('.cm-date-picker')?.remove();
  // Where "@date" starts, checked again before writing
  const from = view.posAtDOM(pill);
  const written = `@${date}`;
  const picker = document.createElement('div');
  picker.className = 'cm-date-picker';
  picker.setAttribute('role', 'dialog');
  picker.setAttribute('aria-label', 'Change the date');

  function write(insert: string, cursor = false): void {
    close();
    if (view.state.sliceDoc(from, from + written.length) === written) {
      view.dispatch({
        changes: { from, to: from + written.length, insert },
        ...(cursor ? { selection: { anchor: from + insert.length } } : {}),
        userEvent: 'input',
      });
    }
    // The text focused only to be edited: focused, the cursor's line shows its dates as written
    if (cursor) {
      view.focus();
    }
  }

  const field = document.createElement('input');
  field.type = 'date';
  field.className = 'cm-date-picker-field';
  field.value = date;
  field.setAttribute('aria-label', 'Date');
  field.addEventListener('change', () => {
    if (dayOf(field.value) !== null && field.value !== date) {
      write(`@${field.value}`);
    }
  });
  picker.append(field);

  const now = new Date();
  const buttons: { label: string; act: () => void; className?: string }[] = [
    {
      label: 'Today',
      act: () => {
        write(`@${dayKey(now)}`);
      },
    },
    {
      label: 'Tomorrow',
      act: () => {
        write(`@${dayKey(addDays(now, 1))}`);
      },
    },
    {
      label: 'Next week',
      act: () => {
        write(`@${dayKey(addDays(now, 7))}`);
      },
    },
    {
      label: 'Edit as text',
      act: () => {
        write(written, true);
      },
    },
    {
      label: 'Remove',
      act: () => {
        write('');
      },
      className: 'danger',
    },
  ];
  const row = document.createElement('div');
  row.className = 'cm-date-picker-actions';
  for (const { label, act, className } of buttons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (className !== undefined) {
      button.className = className;
    }
    button.addEventListener('click', act);
    row.append(button);
  }
  picker.append(row);

  picker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  const onPointerDown = (event: PointerEvent): void => {
    if (!(event.target instanceof Node) || !picker.contains(event.target)) {
      close();
    }
  };
  function close(): void {
    picker.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
  }
  document.addEventListener('pointerdown', onPointerDown, true);

  // Over the page, under the pill, kept within the window
  const box = pill.getBoundingClientRect();
  picker.style.top = `${String(box.bottom + 4)}px`;
  picker.style.left = `${String(Math.max(8, Math.min(box.left, window.innerWidth - 268)))}px`;
  document.body.append(picker);
  const height = picker.getBoundingClientRect().height;
  if (box.bottom + 4 + height > window.innerHeight - 8) {
    picker.style.top = `${String(Math.max(8, box.top - height - 4))}px`;
  }
  field.focus();
}
