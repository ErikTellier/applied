// The Fill section (docs/specs/inspector-figma.md): a box's fills laid one over another, each a colour,
// a gradient (docs/specs/inspector-looks.md) or the picture that fills it
// (docs/specs/shadow-and-image-fill.md); its first colour as swatches until more is used or asked for.
import { useCallback, useRef, useState, type ReactElement } from 'react';
import type { Fill } from '@applied/contracts/style-more';
import {
  asKind,
  fillAdded,
  fillsChanged,
  isGradient,
  opacityOf,
  withOpacity,
  type PaintedKind,
} from '../../board/fill-list.js';
import type { InspectorState } from '../../board/inspector-state.js';
import { imageUrl } from '../../board/image-cache.js';
import type { PictureState } from '../../board/shadow-edits.js';
import {
  ColourChoices,
  ColourRow,
  IconButton,
  IconChoices,
  MenuField,
  MinusIcon,
  OpacityField,
  paintHex,
  PlusIcon,
  Popover,
  Row,
  Section,
  type IconChoice,
} from './controls.js';
import { FILL_ROW } from '../../board/palette-glsl.js';
import { PageColours } from '../colour-picker.js';
import { loadedOnce } from '../loaded.js';
import { fillCss } from './fill-css.js';
import { ColourKindIcon, CropIcon, LinearKindIcon, RadialKindIcon } from './look-icons.js';
import { LookList } from './look-list.js';
import { useCrop, useRestyle } from './restyle.js';
import { useShown } from './settings.js';
import { Swatches } from './swatches.js';
import { type Edit, FILLS } from './shared.js';

/** The most fills a box takes, its colour and its picture counted. */
const MOST_FILLS = 4;

// The gradient's editor, fetched when a gradient is first opened
const gradientEditor = loadedOnce(
  async () => (await import('./gradient-editor.js')).GradientEditor,
);

const KINDS: readonly IconChoice<PaintedKind>[] = [
  { label: 'Colour', value: 'colour', icon: <ColourKindIcon /> },
  { label: 'Linear gradient', value: 'linear', icon: <LinearKindIcon /> },
  { label: 'Radial gradient', value: 'radial', icon: <RadialKindIcon /> },
];

/**
 * FillSection
 *
 * Args:    state, edit: the panel's; dots: the theme's fills as dots above the rows (a note's);
 *          onPicture: a picture's file chosen to fill the boxes, where they take one
 * Returns: the fills, the highest first (docs/specs/inspector-looks.md, items 1 to 3): a row each,
 *          its swatch opening what it is made of (a colour, a gradient, "Picture…"), its value, its
 *          opacity, an eye and a −; + lays one over them. Boxes whose one colour alone differs keep
 *          one row, its colour "Mixed"; lists that differ read "Mixed", + then replacing them. In
 *          short, as it is until more is used or asked for, the first fill's colour as swatches, − in
 *          the title
 */
export function FillSection({
  state,
  edit,
  dots = false,
  onPicture,
}: {
  state: InspectorState;
  edit: Edit;
  dots?: boolean;
  onPicture?: ((file: File) => void) | undefined;
}): ReactElement | null {
  const shows = useShown();
  const more = shows('fillMore');
  const restyle = useRestyle();
  const { opacity, looks } = state;
  // The boxes take one colour each, in their columns: set there, as they always were
  const fills = opacity === undefined || looks?.fills === 'mixed' ? undefined : looks?.fills;
  const apart = opacity !== undefined && looks?.fills === 'mixed' && !looks.plain;
  const gone = fills ? fills.length === 0 : opacity === 0 && !apart;
  const single = fills === undefined || (fills.length === 1 && fills[0]?.kind === 'colour');
  const full = fills !== undefined && fills.length >= MOST_FILLS;
  const file = useRef<HTMLInputElement>(null);
  const choosePicture = (): void => {
    file.current?.click();
  };
  // The first fill's colour, a gradient's being its first stop's: what the swatches and the dots set
  const [first] = fills ?? [];
  const firstColour = first && isGradient(first) ? (first.stops[0]?.color ?? 0) : state.fill;
  const setFirst = (paint: number): void => {
    if (!first || single || (first.kind === 'colour' && first.hidden !== true)) {
      edit('fill', paint);
    } else {
      restyle(
        fillsChanged(([lowest, ...others]) =>
          lowest?.kind === 'picture'
            ? [{ kind: 'colour', color: paint, opacity: 100 }, lowest, ...others]
            : [{ kind: 'colour', color: paint, opacity: 100 }, ...others],
        ),
      );
    }
  };
  const add = {
    label: 'Add a fill',
    icon: <PlusIcon />,
  };

  // One taken away has no section: it is asked for
  if (gone && !shows('fill')) {
    return null;
  }

  return (
    <Section
      title="Fill"
      actions={
        gone ? (
          <IconButton
            {...add}
            press={() => {
              edit('lookOpacity', 100);
            }}
          />
        ) : !more && opacity !== undefined ? (
          <IconButton
            label="Remove the fill"
            icon={<MinusIcon />}
            press={() => {
              if (single && !apart) {
                edit('lookOpacity', 0);
              } else {
                restyle(fillsChanged(() => []));
              }
            }}
          />
        ) : looks && opacity !== undefined && (fills ?? apart) ? (
          <IconButton
            {...add}
            disabled={full ? `${String(MOST_FILLS)} fills at most` : undefined}
            press={() => {
              restyle(
                fillsChanged((now) =>
                  apart ? [{ kind: 'colour', color: 0, opacity: 100 }] : [...now, fillAdded(now)],
                ),
              );
            }}
          />
        ) : undefined
      }
    >
      {!more && !gone && (
        <Swatches
          label="Fill"
          field="fill"
          value={apart ? 'mixed' : firstColour}
          entries={FILLS}
          palette="Fill colors"
          prefix="Fill"
          tries="fill"
          set={setFirst}
        />
      )}
      {more && dots && !gone && !apart && (
        <PageColours row={FILL_ROW} field="fill" value={firstColour} onPick={setFirst} />
      )}
      {more && dots && !gone && !apart && (
        <div role="group" aria-label="Note colours" className="insp-dots">
          {FILLS.map((entry, index) => (
            <button
              key={entry.name}
              type="button"
              aria-label={`Fill ${entry.name}`}
              aria-pressed={firstColour === index}
              title={`${entry.name[0]?.toUpperCase() ?? ''}${entry.name.slice(1)}`}
              style={{ background: entry.color }}
              onClick={() => {
                setFirst(index);
              }}
            />
          ))}
        </div>
      )}
      {more && onPicture && (
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="Fill picture file"
          onChange={(event) => {
            const [chosen] = event.target.files ?? [];
            event.target.value = '';

            if (chosen) {
              onPicture(chosen);
            }
          }}
        />
      )}
      {more && apart && <p className="insp-muted look-mixed">Mixed</p>}
      {more && !gone && fills && (
        <FillRows
          fills={fills}
          state={state}
          edit={edit}
          choosePicture={onPicture && choosePicture}
        />
      )}
      {more && !gone && !fills && !apart && state.picture && (
        <PictureRow picture={state.picture} edit={edit} choose={choosePicture} />
      )}
      {more && !gone && !fills && !apart && (
        <ColourRow
          label="Fill"
          field="fill"
          value={state.fill}
          entries={FILLS}
          palette="Fill colors"
          prefix="Fill"
          set={(paint) => {
            edit('fill', paint);
          }}
          more={onPicture && { label: 'Picture…', press: choosePicture }}
          opacity={
            opacity === undefined
              ? undefined
              : {
                  value: opacity,
                  set: (percent) => {
                    edit('lookOpacity', percent);
                  },
                }
          }
          remove={
            opacity === undefined
              ? undefined
              : {
                  label: 'Remove the fill',
                  press: () => {
                    edit('lookOpacity', 0);
                  },
                }
          }
        />
      )}
    </Section>
  );
}

// The fills in a list. A box's one colour is set by the column it is in, any other by its list
function FillRows({
  fills,
  state,
  edit,
  choosePicture,
}: {
  fills: readonly Fill[];
  state: InspectorState;
  edit: Edit;
  choosePicture: (() => void) | undefined;
}): ReactElement {
  const restyle = useRestyle();
  const single = fills.length === 1;
  const put = (index: number, fill: Fill): void => {
    if (single && fill.kind === 'colour' && fills[0]?.kind === 'colour' && !fills[0].hidden) {
      if (fill.color !== fills[0].color) {
        edit('fill', fill.color);
      } else if (fill.opacity !== fills[0].opacity) {
        edit('lookOpacity', fill.opacity);
      }
    } else {
      restyle(fillsChanged((now) => now.map((one, i) => (i === index ? fill : one))));
    }
  };

  return (
    <LookList
      label="Fills"
      rows={fills.map((fill, index) => {
        // Counted as they are read, from the top
        const name = single ? 'fill' : `fill ${String(fills.length - index)}`;
        const set = (next: Fill): void => {
          put(index, next);
        };

        return {
          name,
          hidden: fill.hidden === true,
          shown:
            fill.kind === 'picture' ? (
              <PictureFill
                name={name}
                fill={fill}
                picture={state.picture}
                edit={edit}
                choose={choosePicture}
                set={set}
              />
            ) : (
              <PaintedFill name={name} fill={fill} set={set} choosePicture={choosePicture} />
            ),
        };
      })}
      onHide={(index, hidden) => {
        restyle(
          fillsChanged((now) =>
            now.map((one, i) =>
              i === index ? { ...one, hidden: hidden ? true : undefined } : one,
            ),
          ),
        );
      }}
      onRemove={(index) => {
        if (single && fills[0]?.kind === 'colour' && !fills[0].hidden) {
          edit('lookOpacity', 0);
        } else {
          restyle(fillsChanged((now) => now.filter((_, i) => i !== index)));
        }
      }}
      onMove={(from, to) => {
        restyle(
          fillsChanged((now) => {
            const others = now.filter((_, i) => i !== from);
            return [...others.slice(0, to), ...now.slice(from, from + 1), ...others.slice(to)];
          }),
        );
      }}
    />
  );
}

const capital = (name: string): string => `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`;

// A colour's or a gradient's row: the swatch, which opens its kind and what it is made of, the hex or
// the gradient's name, the opacity
function PaintedFill({
  name,
  fill,
  set,
  choosePicture,
}: {
  name: string;
  fill: Exclude<Fill, { kind: 'picture' }>;
  set: (fill: Fill) => void;
  choosePicture: (() => void) | undefined;
}): ReactElement {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const label = capital(name);
  const value =
    fill.kind === 'colour'
      ? paintHex('fill', fill.color)
      : fill.kind === 'linear'
        ? 'Linear'
        : 'Radial';

  return (
    <div className="insp-field insp-colour">
      <button
        ref={setButton}
        type="button"
        className="insp-swatch"
        aria-label={`${label}: ${value}, choose a colour`}
        aria-haspopup="true"
        aria-expanded={open}
        title={`${label}: choose a colour`}
        style={{ background: fillCss(fill) }}
        onClick={() => {
          setOpen(!open);
        }}
      />
      <span className="insp-hex" aria-hidden="true">
        {value}
      </span>
      <span className="insp-grow" />
      <OpacityField
        label={`${label} opacity`}
        value={opacityOf(fill)}
        set={(percent) => {
          set(withOpacity(fill, percent));
        }}
      />
      {open && (
        <Popover anchor={button} label={`${label} colours`} onClose={close}>
          <IconChoices
            label="Kind of fill"
            value={fill.kind}
            choices={KINDS}
            choose={(kind) => {
              set(asKind(fill, kind));
            }}
          />
          {isGradient(fill) ? (
            <gradientEditor.Slot fill={fill} set={set} />
          ) : (
            <ColourChoices
              label={label}
              field="fill"
              value={fill.color}
              entries={FILLS}
              palette="Fill colors"
              prefix="Fill"
              set={(color) => {
                set({ ...fill, color });
              }}
            />
          )}
          {choosePicture && (
            <button
              type="button"
              className="insp-text-button"
              onClick={() => {
                close();
                choosePicture();
              }}
            >
              Picture…
            </button>
          )}
        </Popover>
      )}
    </div>
  );
}

// A picture's row among the fills: its thumbnail and its fit, its opacity, its crop
function PictureFill({
  name,
  fill,
  picture,
  edit,
  choose,
  set,
}: {
  name: string;
  fill: Extract<Fill, { kind: 'picture' }>;
  picture: PictureState | undefined;
  edit: Edit;
  choose: (() => void) | undefined;
  set: (fill: Fill) => void;
}): ReactElement {
  const crop = useCrop();

  return (
    <>
      {picture && <PictureField picture={picture} edit={edit} choose={choose} />}
      <span className="insp-field look-opacity">
        <OpacityField
          label={`${capital(name)} opacity`}
          value={fill.opacity}
          set={(opacity) => {
            set({ ...fill, opacity });
          }}
        />
      </span>
      {crop && (
        <IconButton
          label="Crop the picture"
          icon={<CropIcon />}
          disabled={picture?.fit === 0 ? undefined : 'A picture seen whole has no place to choose'}
          press={crop}
        />
      )}
    </>
  );
}

// A picture as a field: its thumbnail and its fit, whose menu also chooses another
function PictureField({
  picture,
  edit,
  choose,
}: {
  picture: PictureState;
  edit: Edit;
  choose: (() => void) | undefined;
}): ReactElement {
  const fit = picture.fit === 'mixed' ? 'Mixed' : picture.fit === 1 ? 'Contain' : 'Cover';

  return (
    <MenuField
      label="Picture"
      value={fit}
      face={
        <>
          {picture.hash === 'mixed' ? (
            <span className="insp-swatch insp-swatch-mixed" />
          ) : (
            <img className="insp-swatch insp-picture" src={imageUrl(picture.hash, 0)} alt="" />
          )}
          <span>{fit}</span>
        </>
      }
      entries={[
        ...['Cover', 'Contain'].map((label, value) => ({
          label,
          chosen: picture.fit === value,
          choose: () => {
            edit('imageFit', value);
          },
        })),
        ...(choose ? [{ label: 'Picture…', choose }] : []),
      ]}
    />
  );
}

// Pictures of boxes whose colours differ (docs/specs/shadow-and-image-fill.md, item 2): their row
// over the colour's; − gives the fill's colour back
function PictureRow({
  picture,
  edit,
  choose,
}: {
  picture: PictureState;
  edit: Edit;
  choose: () => void;
}): ReactElement {
  return (
    <Row>
      <PictureField picture={picture} edit={edit} choose={choose} />
      <IconButton
        label="Remove the picture"
        icon={<MinusIcon />}
        press={() => {
          edit('imageNone', true);
        }}
      />
    </Row>
  );
}
