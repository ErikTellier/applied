// The Text section's style menu on a page with text styles of its own (docs/specs/page-settings.md,
// item 5): they stand in place of the default ones, and one picked sets the text's family, weight,
// size and line height at once. In a file of its own, so that the Text section only wraps its menu
// in it.
import type { ReactElement } from 'react';
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontFamily,
  fontOf,
  fontWeight,
} from '@applied/contracts/brick';
import type { PageTextStyle } from '../../api/notebook.js';
import type { InspectorState } from '../../board/inspector-state.js';
import { usePageDesign } from '../page-design.js';
import { MenuField } from './controls.js';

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
 * TextStyleMenu
 *
 * Args:    state: the selection's; children: the default styles' menu
 * Returns: the page's text styles' menu, the one whose four values the texts have chosen; the
 *          default one on a page without styles
 */
export function TextStyleMenu({
  state,
  children,
}: {
  state: InspectorState;
  children: ReactElement;
}): ReactElement {
  const { textStyles, applyTextStyle } = usePageDesign();

  if (textStyles.length === 0) {
    return children;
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
      entries={textStyles.map((style) => ({
        label: style.name,
        chosen: style === chosen,
        note: String(style.size),
        choose: () => {
          if (style !== chosen) {
            applyTextStyle(style);
          }
        },
      }))}
    />
  );
}
