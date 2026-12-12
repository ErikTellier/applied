// A note's ink in its editor (docs/specs/ribbon-unified.md, items 14 to 18): the strokes drawn over
// its text, kept in the editor's state beside the text, so that a stroke follows the line it
// starts on as text is added or removed above it (its anchor, that line's start, is mapped through
// every change), and so that the editor's history undoes and redoes strokes and text in the order
// they were made (each stroke's effect has its inverse). Apart from the DOM and the drawing, so it
// is unit tested without a browser.
import { invertedEffects, isolateHistory } from '@codemirror/commands';
import {
  StateEffect,
  StateField,
  type ChangeDesc,
  type EditorState,
  type Extension,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import type { NoteStroke } from '../api/notebook.js';

/**
 * InkStroke
 *
 * Usage:  a stroke of the note as the editor keeps it: as saved, with an id of its own for the
 *         page's life (to select, erase or restyle it).
 */
export interface InkStroke extends NoteStroke {
  id: number;
}

// The ids given, one a stroke, for the page's life
let lastId = 0;

/**
 * inkStrokes
 *
 * Args:    ink: strokes as saved
 * Returns: them with ids of their own
 */
export function inkStrokes(ink: readonly NoteStroke[]): InkStroke[] {
  return ink.map((stroke) => ({ ...stroke, id: (lastId += 1) }));
}

// The start of the line holding an offset, the offset kept within the text
const lineStart = (doc: Text, at: number): number =>
  doc.lineAt(Math.min(Math.max(0, at), doc.length)).from;

// An anchor carried through a change: text inserted at a line's start pushes the line down, and
// the stroke with it
const mapAnchor = (stroke: InkStroke, changes: ChangeDesc): InkStroke => {
  const anchor = changes.mapPos(stroke.anchor, 1);
  return anchor === stroke.anchor ? stroke : { ...stroke, anchor };
};

/** Strokes added (drawn, or given back by an undo). */
export const addInk = StateEffect.define<readonly InkStroke[]>({
  map: (strokes, changes) => strokes.map((stroke) => mapAnchor(stroke, changes)),
});

/** Strokes removed, by their ids (erased, deleted, or taken back by an undo). */
export const removeInk = StateEffect.define<readonly number[]>();

/** Strokes changed in place (recoloured), by their ids. */
export const replaceInk = StateEffect.define<readonly InkStroke[]>({
  map: (strokes, changes) => strokes.map((stroke) => mapAnchor(stroke, changes)),
});

/**
 * inkField
 *
 * Usage:  the note's strokes, in the order drawn; each anchor the start of a line of the text.
 */
export const inkField = StateField.define<readonly InkStroke[]>({
  create: () => [],
  update(value, transaction) {
    const doc = transaction.state.doc;
    let next = value;

    if (transaction.docChanged) {
      next = next.map((stroke) => {
        const anchor = lineStart(doc, transaction.changes.mapPos(stroke.anchor, 1));
        return anchor === stroke.anchor ? stroke : { ...stroke, anchor };
      });
    }

    for (const effect of transaction.effects) {
      if (effect.is(addInk)) {
        next = [
          ...next,
          ...effect.value.map((stroke) => ({ ...stroke, anchor: lineStart(doc, stroke.anchor) })),
        ];
      } else if (effect.is(removeInk)) {
        const ids = new Set(effect.value);
        next = next.filter((stroke) => !ids.has(stroke.id));
      } else if (effect.is(replaceInk)) {
        const by = new Map(effect.value.map((stroke) => [stroke.id, stroke]));
        next = next.map((stroke) => {
          const changed = by.get(stroke.id);
          return changed ? { ...changed, anchor: lineStart(doc, changed.anchor) } : stroke;
        });
      }
    }

    return next;
  },
});

// Each ink effect's inverse, for the history: an add taken back, a removal given back, a
// restyle restyled back
const inkHistory = invertedEffects.of((transaction) => {
  const before = transaction.startState.field(inkField, false) ?? [];
  const inverse: StateEffect<unknown>[] = [];

  for (const effect of transaction.effects) {
    if (effect.is(addInk)) {
      inverse.push(removeInk.of(effect.value.map((stroke) => stroke.id)));
    } else if (effect.is(removeInk)) {
      const ids = new Set(effect.value);
      inverse.push(addInk.of(before.filter((stroke) => ids.has(stroke.id))));
    } else if (effect.is(replaceInk)) {
      const ids = new Set(effect.value.map((stroke) => stroke.id));
      inverse.push(replaceInk.of(before.filter((stroke) => ids.has(stroke.id))));
    }
  }

  return inverse;
});

/**
 * inkExtension
 *
 * Args:    ink: the note's strokes as saved
 * Returns: the editor's ink: its field, starting with them, and its history
 */
export function inkExtension(ink: readonly NoteStroke[]): Extension {
  return [inkField.init(() => inkStrokes(ink)), inkHistory];
}

/**
 * inkOf
 *
 * Args:    state: an editor's
 * Returns: its strokes as saved, without their ids
 */
export function inkOf(state: EditorState): NoteStroke[] {
  return (state.field(inkField, false) ?? []).map((stroke) => ({
    anchor: stroke.anchor,
    x: stroke.x,
    y: stroke.y,
    width: stroke.width,
    height: stroke.height,
    color: stroke.color,
    points: stroke.points,
  }));
}

/**
 * inkStep
 *
 * Args:    effect: an ink effect
 * Returns: the transaction that makes it one step of the history of its own, never joined to
 *          the typing before or after it
 */
export function inkStep(effect: StateEffect<unknown>): TransactionSpec {
  return { effects: effect, annotations: isolateHistory.of('full'), userEvent: 'ink' };
}
