// The dock's tools of a database page (docs/specs/database-diagram.md, item 4), in the place of the
// shapes: a table, a relation, an enum, a named type and a group, then the Text tool, whose key a table
// has taken. Icons alone: their names and their keys are in the tooltips. Fetched with the first database
// page, outside the first script.
import type { ReactElement } from 'react';
import type { Tool } from '../../board/shell-store.js';
import { ICONS, type IconName } from '../../database/icons.js';
import { ToolButton } from './dock.js';

const TOOLS: readonly { tool: Tool; label: string; icon: IconName }[] = [
  { tool: 'table', label: 'Table (T)', icon: 'table' },
  { tool: 'relation', label: 'Relation (R)', icon: 'relation' },
  { tool: 'enum', label: 'Enum (E)', icon: 'enum' },
  { tool: 'type', label: 'Named type (Y)', icon: 'type' },
  { tool: 'group', label: 'Group (G)', icon: 'group' },
  { tool: 'text', label: 'Text (X)', icon: 'text' },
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
          d={ICONS[one.icon]}
          on={tool === one.tool}
          press={() => {
            onTool(one.tool);
          }}
        />
      ))}
    </>
  );
}
