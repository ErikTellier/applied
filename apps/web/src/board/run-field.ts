// The field of a text with formulas among its words (docs/specs/formulas-for-people.md, items 35 to 38): what a
// <textarea> cannot hold. An editable element whose value and selection read and write as a textarea's do, so
// that the text editor (text-editor.ts) drives either; each formula is one piece in it, drawn as on paper, which
// the caret goes over and a key deletes whole. Every edit but a composition's is made on the text itself and drawn
// again, with an undo of its own, as the browser's knows nothing of it. Copied, a formula is what was typed; within this app it
// is the same formula. A link (docs/specs/one-simple-app.md, items 24 and 25) is a piece too, its words as the board
// draws them. Fetched with the first text that holds one, or the first Alt+=.
import {
  linkWords,
  RUN_MARK,
  splitRuns,
  type TextRun,
  withoutRuns,
  writeLink,
  writeRun,
} from '@applied/contracts/rich-text';
import { formulaDrawing } from './math-font.js';
import { boardPaints, TEXT_ROW } from './palette-glsl.js';
import { runIn } from './text-layout.js';
import { linkPiece } from './text-marks.js';
import { TEXT_TYPE } from './typed-links.js';

/**
 * TextField
 *
 * Usage:  what a text is written in: a <textarea>, or the field of a text with formulas.
 */
export type TextField = HTMLElement & {
  value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  setSelectionRange: (start: number, end: number) => void;
};

/**
 * RunField
 *
 * Usage:  the field of a text with formulas: `fit` draws them again at the text's size, in CSS pixels, and the
 *         room of its lines; `rectAt` says where an offset of the text is on the window; `onRun` is told of a
 *         formula pressed, by where it starts and ends.
 */
export type RunField = TextField & {
  fit: (fontSize: number, room: number) => void;
  rectAt: (offset: number) => DOMRect;
  onRun: ((start: number, end: number) => void) | undefined;
  /** Asked first about what is pasted: whether it was taken. */
  onPasted: ((data: DataTransfer | null) => boolean) | undefined;
};

// The least space over and under a formula, as a share of the words' size, as the board leaves it (text-layout.ts)
const GAP = 0.12;
// Letters typed one after the other within this time are undone together
const TOGETHER_MS = 1000;
// Undone steps kept at most
const MOST_STEPS = 200;

interface State {
  text: string;
  start: number;
  end: number;
}

const raws = new WeakMap<Node, string>();

/**
 * runNodes
 *
 * Args:    text: words with formulas among them; drawn: whether they are drawn, or only take their place
 * Returns: the nodes that show it, a formula's element empty until sizeRuns
 */
export function runNodes(text: string): Node[] {
  return splitRuns(text).map((part) => {
    if (typeof part === 'string') {
      return document.createTextNode(part);
    }

    const piece = part.link ? linkOf(part) : document.createElement('span');
    piece.classList.add(part.link ? 'text-linked' : 'text-run');
    piece.contentEditable = 'false';
    raws.set(piece, rawOf(part));
    return piece;
  });
}

// A formula or a link as the text holds it
const rawOf = (part: TextRun): string =>
  part.link ? writeLink(part.link, part.id, part.text) : writeRun(part);

// A link's words, as the board shows them
const linkOf = (part: TextRun): HTMLSpanElement =>
  linkPiece(
    linkWords(part),
    { web: part.link?.kind === 'web', gone: part.link?.gone === true },
    (index) => boardPaints.css(TEXT_ROW, index),
  );

/**
 * sizeRuns
 *
 * Args:    element: what holds formulas (runNodes); fontSize: the words' size, in CSS pixels; room: its lines', too;
 *          drawn: false for their place alone
 * Purpose: each formula drawn at that size, as the board will, its line grown for it
 */
export function sizeRuns(element: HTMLElement, fontSize: number, room: number, drawn = true): void {
  for (const piece of element.querySelectorAll<HTMLElement>('.text-run')) {
    const [run] = splitRuns(raws.get(piece) ?? '');

    if (run === undefined || typeof run === 'string') {
      continue;
    }

    const { scale, set } = runIn(run.set, room / fontSize);
    const size = scale * fontSize;
    const gap = GAP * fontSize;
    const svg = drawn ? formulaDrawing()?.(set, size, run.text) : undefined;
    piece.style.width = `${String(set.width * size)}px`;
    piece.style.height = `${String((set.ascent + set.descent) * size + 2 * gap)}px`;
    piece.style.verticalAlign = `${String(-(set.descent * size + gap))}px`;
    piece.replaceChildren(...(svg ? [svg] : []));

    if (svg) {
      svg.style.top = `${String(gap)}px`;
    }
  }
}

// How many letters of the text a node of the field stands for
const lengthOf = (node: Node): number =>
  node instanceof Text ? node.data.length : (raws.get(node)?.length ?? 0);

// A key that takes back, or gives back, what was just done
function undoKey(event: KeyboardEvent): 'undo' | 'redo' | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return undefined;
  }

  const key = event.key.toLowerCase();

  if (key === 'y' || (key === 'z' && event.shiftKey)) {
    return 'redo';
  }

  return key === 'z' ? 'undo' : undefined;
}

/**
 * makeRunField
 *
 * Returns: a field of a text with formulas, empty
 */
export function makeRunField(): RunField {
  const field = document.createElement('div');
  field.contentEditable = 'true';
  field.setAttribute('role', 'textbox');
  field.setAttribute('aria-multiline', 'true');
  field.setAttribute('aria-label', 'Text');

  let size = { fontSize: 16, room: 400 };
  let kept = { start: 0, end: 0 };
  let undone: State[] = [];
  let redone: State[] = [];
  let typedAt = 0;
  let composing = false;

  const read = (): string =>
    Array.from(field.childNodes, (node) =>
      node instanceof Text ? node.data : (raws.get(node) ?? ''),
    ).join('');

  const draw = (text: string): void => {
    // A last line left empty is one too: the browser needs something in it
    field.replaceChildren(...runNodes(text), document.createElement('br'));
    sizeRuns(field, size.fontSize, size.room);
  };

  // An offset of the text as the browser says a place, and back
  const placeOf = (offset: number): [Node, number] => {
    let left = offset;

    for (const [at, node] of field.childNodes.entries()) {
      const length = lengthOf(node);

      if (node instanceof Text && left <= length) {
        return [node, left];
      }

      if (left < length || (left === 0 && length > 0)) {
        return [field, at];
      }

      left -= length;

      // Right after a formula with no words after it
      if (left === 0 && !(node.nextSibling instanceof Text)) {
        return [field, at + 1];
      }
    }

    return [field, Math.max(field.childNodes.length - 1, 0)];
  };
  const offsetOf = (node: Node, offset: number): number => {
    const nodes = [...field.childNodes];

    if (node === field) {
      return nodes.slice(0, offset).reduce((sum, one) => sum + lengthOf(one), 0);
    }

    const at = nodes.findIndex((one) => one.contains(node));
    const before = nodes.slice(0, Math.max(at, 0)).reduce((sum, one) => sum + lengthOf(one), 0);
    return before + (node instanceof Text && node.parentNode === field ? offset : 0);
  };

  const look = (): void => {
    const selection = document.getSelection();

    if (
      selection &&
      selection.rangeCount > 0 &&
      field.contains(selection.anchorNode) &&
      field.contains(selection.focusNode)
    ) {
      const range = selection.getRangeAt(0);
      kept = {
        start: offsetOf(range.startContainer, range.startOffset),
        end: offsetOf(range.endContainer, range.endOffset),
      };
    }
  };
  const select = (start: number, end: number): void => {
    const length = read().length;
    kept = { start: Math.min(start, length), end: Math.min(end, length) };
    document
      .getSelection()
      ?.setBaseAndExtent(...placeOf(kept.start), ...placeOf(Math.max(kept.start, kept.end)));
  };
  const state = (): State => ({ text: read(), ...kept });
  const told = (): void => {
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // A part of the text written over, as one step, or with the letters typed just before
  const write = (start: number, end: number, text: string, typing = false): void => {
    const was = state();
    const now = performance.now();

    if (!typing || now - typedAt > TOGETHER_MS) {
      undone = [...undone.slice(1 - MOST_STEPS), was];
    }

    typedAt = typing ? now : 0;
    redone = [];
    draw(was.text.slice(0, start) + text + was.text.slice(end));
    select(start + text.length, start + text.length);
    told();
  };

  const step = (way: 'undo' | 'redo'): void => {
    const next = way === 'undo' ? undone.pop() : redone.pop();

    if (!next) {
      return;
    }

    (way === 'undo' ? redone : undone).push(state());
    typedAt = 0;
    draw(next.text);
    select(next.start, next.end);
    told();
  };

  // What a key deletes: the selection, the formula beside the caret, or what the browser says
  const deleted = (event: InputEvent): [number, number] => {
    look();
    const { start, end } = kept;

    if (start !== end) {
      return [start, end];
    }

    const back = event.inputType.endsWith('Backward');
    let at = 0;

    for (const node of field.childNodes) {
      const next = at + lengthOf(node);

      if (raws.has(node) && (back ? next : at) === start) {
        return [at, next];
      }

      at = next;
    }

    const [range] = event.getTargetRanges();
    const from = range ? offsetOf(range.startContainer, range.startOffset) : start;
    const to = range ? offsetOf(range.endContainer, range.endOffset) : start;
    return from === to ? (back ? [Math.max(start - 1, 0), start] : [start, start + 1]) : [from, to];
  };

  field.addEventListener('beforeinput', (event) => {
    if (event.inputType === 'insertCompositionText' || event.isComposing) {
      // The input method writes in the field itself: one step, whose start is kept here
      if (!composing) {
        composing = true;
        look();
        undone = [...undone.slice(1 - MOST_STEPS), state()];
        redone = [];
      }

      return;
    }

    event.preventDefault();

    if (event.inputType.startsWith('delete')) {
      const [start, end] = deleted(event);

      if (start < end) {
        write(start, end, '');
      }

      return;
    }

    if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') {
      look();
      write(kept.start, kept.end, '\n');
      return;
    }

    const data = event.data ?? pasted(event.dataTransfer);

    if (event.inputType.startsWith('insert') && data !== '') {
      const [range] = event.getTargetRanges();
      look();
      const start = range ? offsetOf(range.startContainer, range.startOffset) : kept.start;
      const end = range ? offsetOf(range.endContainer, range.endOffset) : kept.end;
      write(start, end, data, event.inputType === 'insertText');
    }
  });
  field.addEventListener('compositionend', () => {
    composing = false;
    typedAt = 0;
    look();
    const { text, start, end } = state();
    draw(text);
    select(start, end);
    told();
  });
  field.addEventListener('keydown', (event) => {
    const way = undoKey(event);

    if (way) {
      event.preventDefault();
      look();
      step(way);
    }
  });
  field.addEventListener('paste', (event) => {
    event.preventDefault();
    look();

    if (made.onPasted?.(event.clipboardData) === true) {
      return;
    }

    const text = pasted(event.clipboardData);

    if (text !== '') {
      write(kept.start, kept.end, text);
    }
  });

  const copy = (event: ClipboardEvent): void => {
    look();
    const text = read().slice(kept.start, kept.end);
    event.preventDefault();

    if (text === '') {
      return;
    }

    event.clipboardData?.setData('text/plain', withoutRuns(text));

    if (text.includes(RUN_MARK)) {
      event.clipboardData?.setData(TEXT_TYPE, text);
    }

    if (event.type === 'cut') {
      write(kept.start, kept.end, '');
    }
  };
  field.addEventListener('copy', copy);
  field.addEventListener('cut', copy);
  field.addEventListener('mousedown', (event) => {
    const piece = event.target instanceof Element ? event.target.closest('.text-run') : null;

    if (piece && event.button === 0 && !event.shiftKey) {
      event.preventDefault();
      const start = offsetOf(field, [...field.childNodes].indexOf(piece));
      made.onRun?.(start, start + lengthOf(piece));
    }
  });

  const made: RunField = Object.assign(field, {
    onRun: undefined,
    onPasted: undefined,
    setSelectionRange: select,
    fit: (fontSize: number, room: number) => {
      if (fontSize !== size.fontSize || room !== size.room) {
        size = { fontSize, room };
        sizeRuns(field, fontSize, room);
      }
    },
    rectAt: (offset: number) => {
      const range = document.createRange();
      const [node, at] = placeOf(offset);
      range.setStart(node, at);
      const rect = range.getBoundingClientRect();

      if (rect.height > 0) {
        return rect;
      }

      // Nothing written there: the piece beside it, or the field
      const beside = node.childNodes[Math.max(at - 1, 0)];
      return beside instanceof HTMLElement && raws.has(beside)
        ? beside.getBoundingClientRect()
        : field.getBoundingClientRect();
    },
    // Told apart below: what is read and written as a textarea's is
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
  });
  const selected = (edge: 'start' | 'end') => (): number => {
    if (document.activeElement === field) {
      look();
    }

    return kept[edge];
  };

  Object.defineProperties(made, {
    value: {
      get: read,
      set: (text: string) => {
        const was = state();

        // The first is what it opens with
        if (was.text !== '' && was.text !== text) {
          undone = [...undone.slice(1 - MOST_STEPS), was];
          redone = [];
        }

        draw(text);
      },
    },
    selectionStart: { get: selected('start') },
    selectionEnd: { get: selected('end') },
  });
  return made;
}

/**
 * pasted
 *
 * Args:    data: the clipboard's
 * Returns: the text in it, with its formulas when this app put it there
 */
export function pasted(data: DataTransfer | null): string {
  const own = data?.getData(TEXT_TYPE) ?? '';
  return own === '' ? (data?.getData('text/plain') ?? '').replace(/\r\n?/gu, '\n') : own;
}
