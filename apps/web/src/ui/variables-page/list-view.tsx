// A list on a variables page (docs/specs/plots-and-algebra.md, item 24): its row shows its first values,
// how many it has and a spark line of them; a double click opens it as a column to edit, one value a row,
// where a column copied from a spreadsheet is pasted whole.
import { useState, type ReactElement } from 'react';

import {
  listInput,
  localValues,
  pastedColumn,
  sparkPoints,
  type ListColumn,
} from './list-column.js';

// The spark line's box, in CSS pixels
const SPARK_WIDTH = 48;
const SPARK_HEIGHT = 14;
// The values a row writes before "… n values"
const ROW_VALUES = 3;

/**
 * Spark
 *
 * Args:    values: a list's first numbers
 * Returns: a small line of them, or nothing for fewer than two
 */
export function Spark({ values }: { values: readonly number[] }): ReactElement | null {
  if (values.length < 2) {
    return null;
  }

  return (
    <svg
      className="vp-spark"
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      viewBox={`-1 -1 ${String(SPARK_WIDTH + 2)} ${String(SPARK_HEIGHT + 2)}`}
      aria-hidden="true"
    >
      <polyline
        points={sparkPoints(values, SPARK_WIDTH, SPARK_HEIGHT)}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * ListValue
 *
 * Args:    column: a list given on the line, its values as typed and its unit
 * Returns: its first values in a box, its count and its spark line
 */
export function ListValue({ column }: { column: ListColumn }): ReactElement {
  const count = column.values.length;
  const first = localValues(
    count <= ROW_VALUES + 1 ? column.values : column.values.slice(0, ROW_VALUES),
  );
  const numbers = column.values.map(Number).filter((value) => Number.isFinite(value));

  return (
    <span className="vp-given vp-list" data-count={count}>
      <span className="vp-box">
        [{first.join(', ')}
        {count > first.length && <span className="vp-muted">, …</span>}]
      </span>
      {column.unit && <span className="vp-unit">{column.unit}</span>}
      <span className="vp-count">
        {count} value{count === 1 ? '' : 's'}
      </span>
      <Spark values={numbers} />
    </span>
  );
}

/**
 * ListEditor
 *
 * Args:    column: the list as it is; label: what a reader is told it is; onDone: called with what the
 *          line is to be sent as, or undefined when given up
 * Returns: the list as a column to edit, one value a row, and its unit
 */
export function ListEditor({
  column,
  label,
  onDone,
}: {
  column: ListColumn;
  label: string;
  onDone: (input: string | undefined) => void;
}): ReactElement {
  const [text, setText] = useState(localValues(column.values).join('\n'));
  const [unit, setUnit] = useState(column.unit);
  const done = (): void => {
    onDone(listInput({ values: text.split('\n'), unit }));
  };

  return (
    <span
      className="vp-list-editor"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          done();
        }
      }}
    >
      <textarea
        className="vp-list-column"
        aria-label={`${label}, one value a row`}
        rows={Math.min(12, Math.max(4, column.values.length + 1))}
        value={text}
        autoFocus
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onPaste={(event) => {
          // A column copied from a spreadsheet, its decimals with a comma, takes the place of the rows chosen
          const pasted = pastedColumn(event.clipboardData.getData('text/plain'));

          if (pasted) {
            event.preventDefault();
            const field = event.currentTarget;
            const next = `${text.slice(0, field.selectionStart)}${pasted.join('\n')}${text.slice(field.selectionEnd)}`;
            setText(next);
          }
        }}
        onKeyDown={(event) => {
          event.stopPropagation();

          if (event.key === 'Escape') {
            event.preventDefault();
            onDone(undefined);
          } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            done();
          }
        }}
      />
      <input
        className="vp-list-unit"
        aria-label={`Unit of ${label}`}
        placeholder="Unit"
        value={unit}
        onChange={(event) => {
          setUnit(event.target.value);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();

          if (event.key === 'Escape') {
            onDone(undefined);
          } else if (event.key === 'Enter') {
            done();
          }
        }}
      />
      <small className="vp-muted">Ctrl+Enter to keep</small>
    </span>
  );
}
