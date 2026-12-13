// The field a table's or an enum's name is written in, in place over its header
// (docs/specs/database-editor.md, item 11): an input laid over the board's canvas, in the header's
// font at the view's zoom, with the reason a name is refused under it ("A table named orders
// exists"). Enter keeps the name (refused while taken), Escape cancels, leaving the field keeps a
// valid name. It is the only text of a Database page's objects written on the board; columns are
// written in the side panel.
import type { NameField } from './database-interaction.js';

// The selection's blue (selection-overlay.ts's SELECTED) and the board's red for a refusal
const ACCENT = '#2563eb';
const REFUSED = '#e5484d';

/**
 * DomNameField
 *
 * Usage:  made once with the board's canvas; the interaction opens, places and closes it.
 */
export class DomNameField implements NameField {
  private readonly input: HTMLInputElement;
  private readonly message: HTMLDivElement;
  private done: ((name: string | undefined) => void) | undefined;
  private check: (name: string) => string | undefined = () => undefined;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onClosed: () => void,
  ) {
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Name');
    this.input.dataset['testid'] = 'database-name';
    Object.assign(this.input.style, {
      position: 'fixed',
      zIndex: '40',
      display: 'none',
      boxSizing: 'border-box',
      padding: '0 6px',
      border: `1.5px solid ${ACCENT}`,
      borderRadius: '6px',
      background: '#ffffff',
      color: '#18181b',
      fontFamily: 'Inter, sans-serif',
      fontWeight: '500',
      outline: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    this.message = document.createElement('div');
    this.message.setAttribute('role', 'alert');
    Object.assign(this.message.style, {
      position: 'fixed',
      zIndex: '40',
      display: 'none',
      padding: '3px 8px',
      borderRadius: '6px',
      background: '#ffffff',
      color: REFUSED,
      font: '12px Inter, sans-serif',
      boxShadow: '0 1px 4px rgba(0, 0, 0, 0.12)',
      whiteSpace: 'nowrap',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.input, this.message);
    this.input.addEventListener('keydown', this.onKey);
    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('blur', this.onBlur);
  }

  /** Whether the field is open. */
  get isOpen(): boolean {
    return this.done !== undefined;
  }

  open(
    box: { x: number; y: number; width: number; height: number; fontSize: number },
    text: string,
    check: (name: string) => string | undefined,
    done: (name: string | undefined) => void,
  ): void {
    this.finish(undefined);
    this.done = done;
    this.check = check;
    this.input.value = text;
    this.input.style.display = 'block';
    this.place(box);
    this.input.focus({ preventScroll: true });

    // A letter typed: the caret after it; the name as it was: all of it selected
    if (text.length === 1) {
      this.input.setSelectionRange(1, 1);
    } else {
      this.input.select();
    }

    this.onInput();
  }

  place(box: { x: number; y: number; width: number; height: number; fontSize: number }): void {
    const canvas = this.canvas.getBoundingClientRect();
    const left = canvas.left + box.x;
    const top = canvas.top + box.y;
    Object.assign(this.input.style, {
      left: `${String(left)}px`,
      top: `${String(top)}px`,
      width: `${String(box.width)}px`,
      height: `${String(Math.max(20, box.height))}px`,
      fontSize: `${String(Math.max(11, box.fontSize))}px`,
    });
    Object.assign(this.message.style, {
      left: `${String(left)}px`,
      top: `${String(top + Math.max(20, box.height) + 4)}px`,
    });
  }

  close(): void {
    this.finish(undefined);
  }

  // The field closed, the name kept or not given to the interaction; the keyboard given back to
  // the board unless the field lost it to something else
  private finish(name: string | undefined, refocus = true): void {
    const done = this.done;

    if (!done) {
      return;
    }

    this.done = undefined;
    this.input.style.display = 'none';
    this.message.style.display = 'none';
    // The keyboard back to the board first: what the name does next (a column opened in the
    // side panel) may take it
    if (refocus) {
      this.onClosed();
    }

    done(name);
  }

  // The reason the name is refused, shown under the field as it is typed
  private readonly onInput = (): void => {
    const refused = this.check(this.input.value);
    this.message.textContent = refused ?? '';
    this.message.style.display = refused === undefined ? 'none' : 'block';
    this.input.style.borderColor = refused === undefined ? ACCENT : REFUSED;
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    // The board's keys stay out of the field
    event.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
      this.finish(undefined);
    } else if (event.key === 'Enter') {
      event.preventDefault();

      if (this.check(this.input.value) === undefined) {
        this.finish(this.input.value);
      }
    }
  };

  // Leaving the field keeps a name that may be kept, else cancels
  private readonly onBlur = (): void => {
    const value = this.input.value;
    this.finish(this.check(value) === undefined ? value : undefined, false);
  };

  /** The field and its message taken off the page. */
  destroy(): void {
    this.done = undefined;
    this.input.remove();
    this.message.remove();
  }
}
