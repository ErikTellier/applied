// The dock's tools of a database page (docs/specs/database-diagram.md, item 4), in the place of the
// shapes: a table, a relation, an enum, a named type and a group, then the Text tool, whose key a table
// has taken. Icons alone: their names and their keys are in the tooltips. Fetched with the first database
// page, outside the first script.
import type { ReactElement } from 'react';
import type { Tool } from '../../board/shell-store.js';
import { ToolButton } from './dock.js';

// The drawing's icons, on the dock's grid of 24 units
const TOOLS: readonly { tool: Tool; label: string; d: string }[] = [
  {
    tool: 'table',
    label: 'Table (T)',
    d: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9.5h18M9.5 9.5V20',
  },
  {
    tool: 'relation',
    label: 'Relation (R)',
    d: 'M7.4 6a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0zM21.8 18a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0zM7.5 6H12v12h4.5',
  },
  {
    tool: 'enum',
    label: 'Enum (E)',
    d: 'M9 6h12M9 12h12M9 18h12M3.8 6h.01M3.8 12h.01M3.8 18h.01',
  },
  {
    tool: 'type',
    label: 'Named type (Y)',
    d: 'M3.5 12V5a1.5 1.5 0 0 1 1.5-1.5h7L21 12.5l-8.5 8.5zM8 8h.01',
  },
  {
    tool: 'group',
    label: 'Group (G)',
    d: 'M3 7V5a2 2 0 0 1 2-2h2M11 3h2M17 3h2a2 2 0 0 1 2 2v2M21 11v2M21 17v2a2 2 0 0 1-2 2h-2M13 21h-2M7 21H5a2 2 0 0 1-2-2v-2M3 13v-2M7.5 8.5h9v7h-9z',
  },
  { tool: 'text', label: 'Text (X)', d: 'M5 7V5h14v2M12 5v14M9.5 19h5' },
];

/**
 * DatabaseTools
 *
 * Args:    tool: the one in use; onTool: makes one the tool in use
 * Returns: the buttons, one after the other
 */
export function DatabaseTools({
  tool,
  onTool,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
}): ReactElement {
  return (
    <>
      {TOOLS.map((one) => (
        <ToolButton
          key={one.tool}
          label={one.label}
          d={one.d}
          on={tool === one.tool}
          press={() => {
            onTool(one.tool);
          }}
        />
      ))}
    </>
  );
}
