// The keys pressed while a field is on its way (docs/specs/one-simple-app.md, items 27 to 29): what a key or a press
// opens may have its code to fetch first, and the board still has the keyboard until its field is there. A letter would
// then be a tool, and Delete the object chosen. So they are kept from the board, and typed in the field once it has the
// keyboard, in their order. In the first script: it is there before the code it waits for.

// The longest a field is waited for: past it, the keys go back to the board, whatever became of its code
const MOST_MS = 10_000;

let stopKeeping: (() => void) | undefined;

const isWritten = (target: unknown): target is HTMLElement =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input, textarea, [contenteditable]'));

// One character typed in a field: written by the field itself when it writes its own, as a text with links does
function type(field: HTMLElement, data: string): void {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.setRangeText(data, field.selectionStart ?? 0, field.selectionEnd ?? 0, 'end');
    field.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data, bubbles: true }));
  } else {
    field.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }
}

/**
 * keepKeys
 *
 * Args:    into: what matches the field waited for; gaveUp: called on Escape, or when it is waited for too long
 * Returns: gives the keys back to the board at once, what was typed forgotten. They also are once the field has the
 *          keyboard, with what was typed in it, or once another field took it
 * Purpose: no key pressed for a field acts on the board, and one pressed in the field is the field's own, however soon:
 *          what was kept is written before it. Until then, Enter is a new line where there may be one, and nothing
 *          elsewhere: what nobody has seen yet is not sent.
 */
export function keepKeys(into: string, gaveUp: () => void): () => void {
  stopKeeping?.();
  let typed: string[] = [];
  let landing: ReturnType<typeof setTimeout> | undefined;
  // A field of the same kind, left for the one waited for
  let left = document.activeElement;

  const stop = (): void => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('paste', onPaste, true);
    window.removeEventListener('focusin', onFocus, true);
    clearTimeout(timer);
    clearTimeout(landing);

    if (stopKeeping === stop) {
      stopKeeping = undefined;
    }
  };
  // What was typed written in the field, and the keys let go of
  const write = (field: HTMLElement): void => {
    stop();
    const oneLine = field instanceof HTMLInputElement;
    typed
      .filter((one) => !oneLine || one !== '\n')
      .forEach((one) => {
        type(field, one);
      });
  };
  // The field has the keyboard: written in once what gave it is done, its caret placed, and made again if it was
  const land = (): void => {
    clearTimeout(landing);
    landing = setTimeout(() => {
      const field = document.activeElement;

      if (field instanceof HTMLElement && field.matches(into)) {
        write(field);
      }
    });
  };
  // A key or a paste in the field itself, which a busy page brings before that: whether it is the field's own
  const landed = ({ target }: Event): boolean => {
    const field = target instanceof Element ? target.closest<HTMLElement>(into) : null;

    if (!field || field === left) {
      return false;
    }

    write(field);
    return true;
  };
  const onFocus = ({ target }: FocusEvent): void => {
    left = null;

    if (target instanceof HTMLElement && target.matches(into)) {
      land();
    } else if (isWritten(target)) {
      stop();
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    if (landed(event)) {
      return;
    }

    event.stopImmediatePropagation();
    const { key } = event;
    const command =
      (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState('AltGraph');

    // The browser's own: a paste, which comes next, a key that waits for its letter, the function keys
    if (key === 'Dead' || /^F\d+$/u.test(key) || (command && key.toLowerCase() === 'v')) {
      return;
    }

    event.preventDefault();

    if (key === 'Escape') {
      stop();
      gaveUp();
    } else if (command) {
      return;
    } else if (key === 'Backspace') {
      typed.pop();
    } else if (key === 'Enter') {
      typed.push('\n');
    } else if (/^.$/su.test(key)) {
      typed.push(key);
    }
  };
  const onPaste = (event: ClipboardEvent): void => {
    if (landed(event)) {
      return;
    }

    event.stopImmediatePropagation();
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';
    typed = typed.concat(Array.from(text.replaceAll('\r\n', '\n')));
  };
  const timer = setTimeout(() => {
    // Another window in front: the field has the keyboard, and was not told
    if (document.activeElement?.matches(into)) {
      land();
    } else {
      stop();
      gaveUp();
    }
  }, MOST_MS);

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('paste', onPaste, true);
  window.addEventListener('focusin', onFocus, true);
  stopKeeping = stop;
  return stop;
}
