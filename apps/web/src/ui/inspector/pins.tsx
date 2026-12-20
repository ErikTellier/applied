// The pins' row of the Layout section (docs/specs/inspector-looks.md, item 18): what an object follows
// of its frame when the frame is given another size. A small square, the object inside its frame,
// whose four edges are pressed as in Figma, and beside it what is followed across and down, in words,
// with the two an edge does not say: the centre and the scale.
import type { ReactElement } from 'react';
import { type Pin, PINS } from '@applied/contracts/layout-more';
import type { PinProperty } from '../../board/pin-edits.js';
import type { Common } from '../../board/inspector-state.js';
import { MenuField } from './controls.js';
import type { Edit } from './shared.js';
import './pins.css';

// An axis: its name, its edges, and what each pin of PINS reads
const AXES = [
  {
    property: 'pinAcross',
    label: 'Pin across',
    icon: 'M2.5 8h11M5 5.5 2.5 8 5 10.5M11 5.5 13.5 8 11 10.5',
    edges: ['left', 'right'],
    words: ['Left', 'Right', 'Left and right', 'Center', 'Scale'],
  },
  {
    property: 'pinDown',
    label: 'Pin up and down',
    icon: 'M8 2.5v11M5.5 5 8 2.5 10.5 5M5.5 11 8 13.5 10.5 11',
    edges: ['top', 'bottom'],
    words: ['Top', 'Bottom', 'Top and bottom', 'Center', 'Scale'],
  },
] as const;

const held = (pin: Common<Pin>, end: boolean): boolean =>
  pin === 'both' || pin === (end ? 'end' : 'start');

/**
 * pressed
 *
 * Args:    pin: what is followed along an axis; end: whether its right or bottom edge is pressed,
 *          its left or top one otherwise
 * Returns: what is followed then: both edges once the second is pressed, the other alone when one of
 *          the two is let go, the centre when the only one is
 */
export function pressed(pin: Common<Pin>, end: boolean): Pin {
  const other: Pin = end ? 'start' : 'end';

  if (held(pin, end)) {
    return pin === 'both' ? other : 'centre';
  }

  return pin === other ? 'both' : end ? 'end' : 'start';
}

/**
 * PinsRow
 *
 * Args:    across, down: what the objects selected follow of their frames; edit: the panel's
 * Returns: the square, each edge a toggle named by its side, and the two menus
 */
export function PinsRow({
  across,
  down,
  edit,
}: {
  across: Common<Pin>;
  down: Common<Pin>;
  edit: Edit;
}): ReactElement {
  const pins: Record<PinProperty, Common<Pin>> = { pinAcross: across, pinDown: down };

  return (
    <div className="insp-pins">
      <div role="group" aria-label="Pins" className="insp-pins-square">
        <span aria-hidden="true" />
        {AXES.map(({ property, edges }) =>
          edges.map((edge, i) => {
            const pin = pins[property];

            return (
              <button
                key={edge}
                type="button"
                data-edge={edge}
                aria-label={`Pin ${edge}`}
                aria-pressed={held(pin, i === 1)}
                title={`Pin ${edge}`}
                onClick={() => {
                  edit(property, PINS.indexOf(pressed(pin, i === 1)));
                }}
              />
            );
          }),
        )}
      </div>
      <div className="insp-pins-menus">
        {AXES.map(({ property, label, icon, words }) => {
          const pin = pins[property];
          const name = pin === 'mixed' ? 'Mixed' : (words[PINS.indexOf(pin)] ?? 'Mixed');

          return (
            <MenuField
              key={property}
              label={label}
              value={name}
              face={
                <>
                  <span className="insp-lead" aria-hidden="true">
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d={icon} />
                    </svg>
                  </span>
                  <span>{name}</span>
                </>
              }
              entries={words.map((word, i) => ({
                label: word,
                chosen: PINS[i] === pin,
                choose: () => {
                  edit(property, i);
                },
              }))}
            />
          );
        })}
      </div>
    </div>
  );
}
