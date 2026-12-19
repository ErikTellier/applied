// The edges of a variables page's columns (docs/specs/formulas-for-people.md, item 42), over each section's
// table: dragged, the column takes that width on the whole page; pressed twice, it fits what it holds again.
import { useRef, type ReactElement } from 'react';
import type { Columns, HandWidths } from './column-widths.js';

/**
 * ColumnEdges
 *
 * Args:    columns: as they are laid out; hand: the widths set by hand; onSet: those changed, `done` once
 *          the edge is let go
 * Returns: the two edges, the second left out when the value reaches the table's end
 */
export function ColumnEdges({
  columns,
  hand,
  onSet,
}: {
  columns: Columns;
  hand: HandWidths;
  onSet: (hand: HandWidths, done: boolean) => void;
}): ReactElement {
  const drag = useRef<{ from: number; width: number } | undefined>(undefined);
  const edges = [
    { column: 'name', at: columns.name, label: 'Width of the names' },
    ...(columns.under
      ? []
      : [
          {
            column: 'value',
            at: columns.name + columns.value,
            label: 'Width of the values',
          } as const,
        ]),
  ] as const;

  return (
    <>
      {edges.map(({ column, at, label }) => (
        <span
          key={column}
          className="vp-edge"
          role="separator"
          aria-orientation="vertical"
          aria-label={label}
          title="Drag: its width. Double click: the width of what it holds"
          style={{ left: at }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { from: event.clientX, width: columns[column] };
          }}
          onPointerMove={(event) => {
            if (drag.current) {
              const width = drag.current.width + event.clientX - drag.current.from;
              onSet({ ...hand, [column]: Math.max(1, Math.round(width)) }, false);
            }
          }}
          onPointerUp={() => {
            if (drag.current) {
              drag.current = undefined;
              onSet(hand, true);
            }
          }}
          onDoubleClick={() => {
            // Fitted again: the other alone keeps the width set by hand
            const { name, value } = hand;
            const others =
              column === 'name'
                ? value === undefined
                  ? {}
                  : { value }
                : name === undefined
                  ? {}
                  : { name };
            onSet(others, true);
          }}
        />
      ))}
    </>
  );
}
