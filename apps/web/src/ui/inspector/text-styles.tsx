// The Text section's style menu on a page with text styles of its own (docs/specs/page-settings.md,
// item 5): they stand in place of the default ones, and one picked sets the text's family, weight,
// size and line height at once. In a file of its own, so that the Text section only wraps its menu
// in it. The styles are the project's text style variables (docs/specs/variables-and-prefabs.md,
// item 20), the page's first: one picked is applied and the texts linked to it, so that they follow
// its changes.
import { cloneElement, useSyncExternalStore, type ReactElement } from 'react';
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontFamily,
  fontOf,
  fontWeight,
} from '@applied/contracts/brick';
import type { PageTextStyle } from '../../api/notebook.js';
import type { InspectorState } from '../../board/inspector-state.js';
import { boardVariables, groupOf } from '../../board/variables.js';
import { usePageDesign } from '../page-design.js';
import { MenuField, type MenuEntry } from './controls.js';

/** The weights' names, in FONT_WEIGHTS' order. */
export const WEIGHT_NAMES = ['Regular', 'Medium', 'Semibold', 'Bold'] as const;

/**
 * styleNote
 *
 * Args:    style: a page's text style
 * Returns: its values in words: "Inter · 32 · Semibold", its line height after when it has one
 */
export function styleNote(style: PageTextStyle): string {
  return [
    FONT_FAMILIES[fontFamily(style.font)],
    String(style.size),
    WEIGHT_NAMES[fontWeight(style.font)],
    ...(style.lineHeight > 0 ? [`${String(style.lineHeight)} %`] : []),
  ].join(' · ');
}

// A style as its entry is written in the menu, small enough to choose by
const FACES: Readonly<Record<(typeof FONT_FAMILIES)[number], string>> = {
  Inter: 'Inter, system-ui, sans-serif',
  'Source Serif 4': '"Source Serif 4", Georgia, serif',
  'JetBrains Mono': '"JetBrains Mono", ui-monospace, monospace',
  Caveat: 'Caveat, cursive',
};

/**
 * styleFace
 *
 * Args:    style: a page's text style
 * Returns: the CSS its name is shown in: its family and weight
 */
export function styleFace(style: PageTextStyle): { fontFamily: string; fontWeight: number } {
  return {
    fontFamily: FACES[FONT_FAMILIES[fontFamily(style.font)] ?? 'Inter'],
    fontWeight: FONT_WEIGHTS[fontWeight(style.font)] ?? 400,
  };
}

/**
 * useNewStyleEntry
 *
 * Args:    state: the selection's
 * Returns: the style menu's last entry, "New style from this text": a text style variable made of
 *          the texts' family, weight, size and line height, in the variables page last used, the
 *          texts then linked to it; none when they differ or there are no variables to make
 * Purpose: a text style is made where its looks are chosen, on a text, as a colour is made a
 *          variable from its row (docs/specs/variables-pages.md, use case 4)
 */
export function useNewStyleEntry(state: InspectorState): MenuEntry | undefined {
  const design = usePageDesign();
  const actions = design.variables;
  const { textPx, lineHeight, fontFamily: family, fontWeight: weight } = state;

  if (
    actions === undefined ||
    textPx === 'mixed' ||
    lineHeight === 'mixed' ||
    family === 'mixed' ||
    weight === 'mixed'
  ) {
    return undefined;
  }

  const homes = design.variablesPages ?? [];
  const home = homes.find((page) => page.id === design.lastVariables)?.id ?? homes[0]?.id;

  return {
    label: 'New style from this text',
    apart: true,
    choose: () => {
      actions.makeStyle({ font: fontOf(family, weight), size: textPx, lineHeight }, 'Style', home);
    },
  };
}

/**
 * TextStyleMenu
 *
 * Args:    state: the selection's; children: the default styles' menu
 * Returns: the page's text styles' menu, the one whose four values the texts have chosen; the
 *          default one on a page without styles. Either ends with "New style from this text"
 */
export function TextStyleMenu({
  state,
  children,
}: {
  state: InspectorState;
  children: ReactElement<{ entries: readonly MenuEntry[] }>;
}): ReactElement {
  const design = usePageDesign();
  const { applyTextStyle } = design;
  const newStyle = useNewStyleEntry(state);
  const variables = useSyncExternalStore(
    (listener) => boardVariables.subscribe(listener),
    () => boardVariables.all(),
  );
  // The style variables, the page's own first under their own names; else the page's list as it
  // was given (a panel drawn without a board)
  const styleVariables = variables.filter((variable) => variable.style !== undefined);
  const own = styleVariables.filter((variable) => variable.page === design.page);
  const textStyles: (PageTextStyle & { variable?: number })[] =
    design.variables && styleVariables.length > 0
      ? [...own, ...styleVariables.filter((variable) => variable.page !== design.page)].map(
          (variable) => ({
            name: variable.page === design.page ? groupOf(variable.name).own : variable.name,
            font: variable.style?.font ?? 0,
            size: variable.style?.size ?? 16,
            lineHeight: variable.style?.lineHeight ?? 0,
            variable: variable.id,
          }),
        )
      : [...design.textStyles];

  if (textStyles.length === 0) {
    return newStyle
      ? cloneElement(children, { entries: [...children.props.entries, newStyle] })
      : children;
  }

  const { textPx, lineHeight } = state;
  const font =
    state.fontFamily === 'mixed' || state.fontWeight === 'mixed'
      ? 'mixed'
      : fontOf(state.fontFamily, state.fontWeight);
  const chosen = textStyles.find(
    (style) => style.size === textPx && style.font === font && style.lineHeight === lineHeight,
  );
  const mixed = textPx === 'mixed' || font === 'mixed' || lineHeight === 'mixed';
  const value = chosen?.name ?? (mixed ? 'Mixed' : 'None');

  return (
    <MenuField
      label="Text style"
      value={value}
      face={<span>{value}</span>}
      entries={[
        ...textStyles.map((style) => ({
          label: style.name,
          chosen: style === chosen,
          note: String(style.size),
          choose: () => {
            const applied = style !== chosen;

            if (applied) {
              applyTextStyle(style);
            }

            if (style.variable !== undefined) {
              // The values written are the step; a style already shown is linked as a step of its own
              design.variables?.link('textStyle', style.variable, !applied);
            }
          },
        })),
        ...(newStyle ? [newStyle] : []),
      ]}
    />
  );
}
