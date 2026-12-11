// The tool bar (docs/specs/interface-shell.md, Key functionality 1 to 3 and 10): centred at the
// bottom, three cards: Ajouter; Selection, a separator, Rectangle and the shapes to come; the
// icon library (docs/specs/icon-library.md), the frame (docs/specs/frames.md) and the note (docs/specs/note.md). Each button shows its shortcut's letter. One `nav`
// labelled "Outils"; one of its buttons in the Tab order, the arrows moving between all of them
// across the cards (a roving tab index); the active tool pressed.
import { Fragment, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { Tool } from '../board/shell-store.js';
import { LIBRARY_TOGGLE } from './icon-library.js';
import {
  AddIcon,
  DiamondIcon,
  ElbowArrowIcon,
  EllipseIcon,
  FrameIcon,
  IconsIcon,
  LineIcon,
  NoteIcon,
  PencilIcon,
  RectangleIcon,
  SelectIcon,
  TextIcon,
} from './icons.js';

/** The tooltip of a button whose work is not there yet. */
export const SOON = 'Coming soon';

// A button of the bar: its name, its icon, its shortcut's letter if any, the tool it chooses
// (none: to come) or whether it opens the icon library, whether a separator follows it
interface ToolButtonSpec {
  label: string;
  icon: () => ReactElement;
  letter?: string;
  tool?: Tool;
  library?: boolean;
  separated?: boolean;
}

/** The bar's cards and their buttons, in the design's order. */
export const TOOL_GROUPS: ToolButtonSpec[][] = [
  [{ label: 'Add', icon: AddIcon }],
  [
    { label: 'Select (V)', icon: SelectIcon, letter: 'V', tool: 'select', separated: true },
    { label: 'Rectangle (R)', icon: RectangleIcon, letter: 'R', tool: 'rectangle' },
    { label: 'Ellipse (O)', icon: EllipseIcon, letter: 'O', tool: 'ellipse' },
    { label: 'Diamond (D)', icon: DiamondIcon, letter: 'D', tool: 'diamond' },
    { label: 'Elbow arrow (A)', icon: ElbowArrowIcon, letter: 'A', tool: 'arrow' },
    { label: 'Line (L)', icon: LineIcon, letter: 'L', tool: 'line' },
    { label: 'Pencil (P)', icon: PencilIcon, letter: 'P', tool: 'pencil' },
    { label: 'Text (T)', icon: TextIcon, letter: 'T', tool: 'text' },
  ],
  [
    { label: 'Icon library (I)', icon: IconsIcon, letter: 'I', library: true },
    { label: 'Frame (F)', icon: FrameIcon, letter: 'F', tool: 'frame' },
    { label: 'Note (N)', icon: NoteIcon, letter: 'N', tool: 'note' },
  ],
];

const COUNT = TOOL_GROUPS.flat().length;

/**
 * ToolBar
 *
 * Args:    tool: the active one; onTool: called with the tool chosen; library: whether the icon
 *          library is open; onLibrary: its button pressed (docs/specs/icon-library.md)
 * Returns: the bar
 */
export function ToolBar({
  tool,
  onTool,
  library = false,
  onLibrary = () => undefined,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  library?: boolean;
  onLibrary?: () => void;
}): ReactElement {
  const [focused, setFocused] = useState(1);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? COUNT - 1
          : step === 0
            ? undefined
            : (focused + step + COUNT) % COUNT;

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    setFocused(next);
    buttons.current[next]?.focus();
  };

  let index = 0;

  return (
    <nav aria-label="Tools" className="tool-bar" onKeyDown={onKeyDown}>
      {TOOL_GROUPS.map((group) => (
        <div key={group[0]?.label} className="tool-group">
          {group.map((button) => {
            const i = index++;
            const Icon = button.icon;
            const own = button.tool;
            const works = own !== undefined || button.library === true;
            const pressed = button.library === true ? library : own !== undefined && own === tool;

            return (
              <Fragment key={button.label}>
                <button
                  ref={(element) => {
                    buttons.current[i] = element;
                  }}
                  type="button"
                  className="tool-button"
                  aria-label={button.label}
                  aria-pressed={works ? pressed : undefined}
                  // A press on it is not outside the library, which it opens and closes itself
                  {...(button.library === true ? { [LIBRARY_TOGGLE]: '' } : {})}
                  aria-disabled={works ? undefined : true}
                  title={works ? button.label : SOON}
                  tabIndex={i === focused ? 0 : -1}
                  onFocus={() => {
                    setFocused(i);
                  }}
                  onClick={() => {
                    if (button.library === true) {
                      onLibrary();
                    } else if (own !== undefined) {
                      onTool(own);
                    }
                  }}
                >
                  <Icon />
                  {button.letter && (
                    <span aria-hidden="true" className="tool-letter">
                      {button.letter}
                    </span>
                  )}
                </button>
                {button.separated && <div aria-hidden="true" className="tool-separator" />}
              </Fragment>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
