// What the Text section sets past the font (docs/specs/inspector-looks.md, items 13 to 17),
// each once it is used or asked for: the space between the letters and the most lines shown, then the
// capitals and the text's place from top to bottom. Each press changes its own setting of every object selected, and
// leaves the others as each has them.
import type { ReactElement } from 'react';
import {
  MAX_LETTER_SPACING,
  MAX_LINES,
  MIN_SPACING,
  type StyleMore,
  type TextCase,
  type VerticalAlign,
} from '@applied/contracts/style-more';
import type { LetteringState } from '../../board/inspector-state.js';
import { IconChoices, type IconChoice, NumberField, Row } from './controls.js';
import { type InspectorActions, percents } from './shared.js';

const SPACINGS = [-5, 0, 5, 10, 20];

// The lines behind the field's chevron; 0 is as many as the text has
const LINES = [
  { label: 'All', value: 0 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
  { label: '3', value: 3 },
  { label: '5', value: 5 },
];

// A 16 px icon, the canvas's strokes
const drawn = (path: string): ReactElement => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={path} />
  </svg>
);

const lettered = (letters: string): ReactElement => (
  <span aria-hidden="true" style={{ fontSize: 12 }}>
    {letters}
  </span>
);

const CASES: readonly IconChoice<TextCase | 'typed'>[] = [
  { label: 'As typed', value: 'typed', icon: lettered('Ag') },
  { label: 'Upper case', value: 'upper', icon: lettered('AG') },
  { label: 'Lower case', value: 'lower', icon: lettered('ag') },
  { label: 'Title case', value: 'title', icon: lettered('Aa') },
];

const PLACES: readonly IconChoice<VerticalAlign>[] = [
  { label: 'Align top', value: 'top', icon: drawn('M4 4h16M12 20V9M8 13l4-4 4 4') },
  { label: 'Align middle', value: 'middle', icon: drawn('M4 12h16M12 3v5M12 21v-5') },
  { label: 'Align bottom', value: 'bottom', icon: drawn('M4 20h16M12 4v11M8 11l4 4 4-4') },
];

/**
 * TextLooks
 *
 * Args:    lettering: what the texts selected have; onStyle: called with what is done to each look
 * Returns: the two rows: letter spacing and lines at most, then capitals and top to bottom
 */
export function TextLooks({
  lettering,
  onStyle,
}: {
  lettering: LetteringState;
  onStyle: NonNullable<InspectorActions['onStyle']>;
}): ReactElement {
  const set = (change: Partial<StyleMore>): void => {
    onStyle((style) => ({ style: { ...style, ...change } }));
  };

  return (
    <>
      <Row>
        <NumberField
          label="Letter spacing"
          lead={drawn('M4 5v14M20 5v14M8 16l4-9 4 9M9.5 13h5')}
          value={lettering.spacing}
          unit=" %"
          min={MIN_SPACING}
          max={MAX_LETTER_SPACING}
          presets={percents(SPACINGS)}
          set={(spacing) => {
            set({ spacing: spacing === 0 ? undefined : spacing });
          }}
        />
        <NumberField
          label="Lines at most"
          lead={drawn('M4 6h16M4 12h16M4 18h6M15 18h.01M19 18h.01')}
          value={lettering.lines}
          min={0}
          max={MAX_LINES}
          auto={{ label: 'All', from: 0 }}
          presets={LINES}
          set={(lines) => {
            set({ lines: lines === 0 ? undefined : lines });
          }}
        />
      </Row>
      <Row>
        <IconChoices
          label="Case"
          value={lettering.case}
          choices={CASES}
          choose={(how) => {
            set({ case: how === 'typed' ? undefined : how });
          }}
        />
        <span className="insp-fixed">
          <IconChoices
            label="Top to bottom"
            value={lettering.vertical}
            choices={PLACES}
            choose={(vertical) => {
              set({ vertical: vertical === 'middle' ? undefined : vertical });
            }}
          />
        </span>
      </Row>
    </>
  );
}
