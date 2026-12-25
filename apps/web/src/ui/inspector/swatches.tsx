// A colour as it is first shown (docs/specs/one-simple-app.md, item 6): swatches, one press setting one.
// The page's own colours come first, then the theme's, six at most, then a "+" that opens the
// picker its row with its code opens. A colour that is none of them is shown first, as the one
// chosen, so that the panel never says a colour the object does not have.
import { useState, type ReactElement } from 'react';
import { hexOf } from '@applied/contracts/brick';
import { boardPaints } from '../../board/palette-glsl.js';
import { cssOf, usePaint } from '../colour-picker.js';
import { usePageDesign } from '../page-design.js';
import { useTryColour } from './try-colour.js';
import { ColourPopover, named, paintCss, PAINT_ROWS, type ColourProps } from './controls.js';

/** How many swatches a colour offers, the one that is none of them aside. */
const MOST_SWATCHES = 6;

// The theme's colours offered, the everyday ones first: the palettes' indexes
const FILLS_OFFERED = [0, 4, 2, 3, 6, 7];
const COLOURS_OFFERED = [0, 1, 2, 3, 5, 6];

// A swatch: its name, its colour, what a press does
interface Swatch {
  key: string;
  name: string;
  css: string;
  border?: string | undefined;
  rgba: number;
  paint: number | undefined;
  press: () => void;
}

/**
 * Swatches
 *
 * Args:    see ColourProps: the same as ColourRow's, so the two set the same colour
 * Returns: the swatches, then "+"
 */
export function Swatches(colour: ColourProps): ReactElement {
  const { label, field, kind = field, value, entries, palette, prefix, set, tries } = colour;
  const { colours } = usePageDesign();
  const row = PAINT_ROWS[kind];
  const over = useTryColour(tries);
  const { apply, error } = usePaint(row, set);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const held = value === 'mixed' ? undefined : boardPaints.rgba(row, value);
  const offered: Swatch[] = colours.map(({ name, rgba }, index) => ({
    key: `page-${String(index)}`,
    name: `${prefix} ${name}`,
    css: cssOf(rgba),
    rgba,
    paint: boardPaints.idOf(rgba),
    press: () => {
      apply(rgba);
    },
  }));

  for (const index of field === 'fill' ? FILLS_OFFERED : COLOURS_OFFERED) {
    const entry = entries[index];
    const rgba = boardPaints.rgba(row, index);

    // A colour of the page that is one of the theme's is offered once
    if (entry && !offered.some((one) => one.rgba === rgba)) {
      offered.push({
        key: `theme-${String(index)}`,
        name: `${prefix} ${entry.name}`,
        css: entry.color,
        border: entry.border,
        rgba,
        paint: index,
        press: () => {
          set(index);
        },
      });
    }
  }

  const shown = offered.slice(0, MOST_SWATCHES);

  if (held !== undefined && value !== 'mixed' && !shown.some((one) => one.rgba === held)) {
    shown.unshift({
      key: 'held',
      name: `${prefix} ${hexOf(held)}`,
      css: paintCss(kind, value),
      rgba: held,
      paint: undefined,
      press: () => undefined,
    });
  }

  return (
    <>
      <div role="group" aria-label={named(label, value)} className="insp-swatches">
        {shown.map((one) => (
          <button
            key={one.key}
            type="button"
            aria-label={one.name}
            aria-pressed={one.rgba === held}
            title={one.name}
            style={{ background: one.css, borderColor: one.border }}
            {...over(one.paint)}
            onClick={one.press}
          />
        ))}
        <button
          ref={setButton}
          type="button"
          className="insp-swatch-more"
          aria-label={`${label}: more colours`}
          aria-haspopup="true"
          aria-expanded={open}
          title="More colours"
          onClick={() => {
            setOpen(!open);
          }}
        >
          +
        </button>
      </div>
      {error !== undefined && (
        <p role="alert" className="colour-error">
          {error}
        </p>
      )}
      {open && (
        <ColourPopover
          anchor={button}
          {...{ label, field, kind, value, entries, palette, prefix, set, tries }}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
