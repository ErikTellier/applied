// The shell's top bar (docs/specs/whiteboard-shell.md, Key functionality 1): over the board and the
// inspector, a thin quiet row that replaces the title bar and the ribbon's fixed bar. Its left
// holds what moves between pages and through the history (hide the tree, Back, Forward, Undo,
// Redo), its middle the path of the page shown (its folder, the pages above it, then its title,
// the pages above clickable to open them), its right the
// inspector's switch. Everything else lives next to what it acts on, or in Ctrl+K.
import type { ReactElement, ReactNode } from 'react';
import { BackIcon, ForwardIcon, ListsIcon, RedoIcon, UndoIcon } from '../icons.js';
import './top-bar.css';

// The inspector's icon: a window with its right column marked
const InspectorIcon = (): ReactElement => (
  <svg
    aria-hidden="true"
    width={18}
    height={18}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinejoin="round"
  >
    <path d="M4 4h16v16H4zM15 4v16" />
  </svg>
);

/**
 * TopBarProps
 *
 * Usage:  what the top bar shows and runs.
 * Fields:
 *   - folder, ancestors, title: the path of the page shown (its section's name, the pages above it
 *     with the top one first, its title)
 *   - onOpenPage: opens a page above the one shown, from its crumb
 *   - treeShown, inspectorShown: whether the tree and the inspector are shown (their buttons pressed)
 *   - canBack, canForward: whether Back and Forward lead somewhere
 *   - onTree, onBack, onForward, onUndo, onRedo, onInspector: what each button runs
 *   - children: extra items placed before the inspector's switch (none today)
 */
export interface TopBarProps {
  folder: string;
  ancestors: readonly { id: number; title: string }[];
  title: string;
  onOpenPage: (id: number) => void;
  treeShown: boolean;
  inspectorShown: boolean;
  canBack: boolean;
  canForward: boolean;
  onTree: () => void;
  onBack: () => void;
  onForward: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInspector: () => void;
  children?: ReactNode;
}

/**
 * TopBar
 *
 * Args:    props: TopBarProps
 * Returns: the bar: its buttons (named with their keys, for the tooltip and screen readers) and the
 *          page's path
 * Purpose: the few commands used on every page stay one click away without a ribbon
 */
export function TopBar(props: TopBarProps): ReactElement {
  const button = (
    label: string,
    icon: ReactElement,
    run: () => void,
    options: { disabled?: boolean; pressed?: boolean } = {},
  ): ReactElement => (
    <button
      type="button"
      className="top-bar-button"
      aria-label={label}
      title={label}
      disabled={options.disabled}
      aria-pressed={options.pressed}
      // The board keeps the keyboard: a click here must not take its focus
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={run}
    >
      {icon}
    </button>
  );

  return (
    <header className="top-bar">
      {button('Hide the tree (Ctrl+Shift+\\)', <ListsIcon />, props.onTree, {
        pressed: props.treeShown,
      })}
      {button('Back (Alt+Left)', <BackIcon />, props.onBack, { disabled: !props.canBack })}
      {button('Forward (Alt+Right)', <ForwardIcon />, props.onForward, {
        disabled: !props.canForward,
      })}
      <span className="top-bar-divider" />
      {button('Undo (Ctrl+Z)', <UndoIcon />, props.onUndo)}
      {button('Redo (Ctrl+Y)', <RedoIcon />, props.onRedo)}
      <nav className="top-bar-path" aria-label="Path">
        {props.folder !== '' && (
          <>
            <span className="top-bar-folder">{props.folder}</span>
            <span className="top-bar-slash">/</span>
          </>
        )}
        {props.ancestors.map((ancestor) => (
          <span key={ancestor.id} className="top-bar-crumb">
            <button
              type="button"
              className="top-bar-ancestor"
              title={ancestor.title}
              // As for the buttons, the board keeps the keyboard
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                props.onOpenPage(ancestor.id);
              }}
            >
              {ancestor.title}
            </button>
            <span className="top-bar-slash">/</span>
          </span>
        ))}
        <span className="top-bar-title">{props.title}</span>
      </nav>
      <span className="top-bar-space" />
      {props.children}
      {button('Inspector (Ctrl+I)', <InspectorIcon />, props.onInspector, {
        pressed: props.inspectorShown,
      })}
    </header>
  );
}
