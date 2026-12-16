// The Fill section (docs/specs/inspector-figma.md): a box's colour and its opacity, or the picture that
// fills it (docs/specs/shadow-and-image-fill.md); swatches in Simplified.
import { useRef, type ReactElement } from 'react';
import type { InspectorState } from '../../board/inspector-state.js';
import { imageUrl } from '../../board/image-cache.js';
import type { PictureState } from '../../board/shadow-edits.js';
import { ColourRow, IconButton, MenuField, MinusIcon, PlusIcon, Row, Section } from './controls.js';
import { FILL_ROW } from '../../board/palette-glsl.js';
import { PageColours } from '../colour-picker.js';
import { useSimplified } from '../shell/mode.js';
import { Swatches } from './swatches.js';
import { type Edit, FILLS } from './shared.js';

/**
 * FillSection
 *
 * Args:    state, edit: the panel's; dots: the theme's fills as dots above the row (a note's);
 *          onPicture: a picture's file chosen to fill the boxes, where they take one
 * Returns: the fill's row (swatch, hex, opacity) and its −, which makes it see-through (opacity
 *          0), + giving it back; a body with no opacity keeps its row alone. Under the colours of
 *          its swatch, "Picture…" (docs/specs/shadow-and-image-fill.md); once there is one, its
 *          row over the colour's, which shows around it when it is contained. In Simplified, its
 *          colours as swatches, − in the title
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
}): ReactElement {
  const simplified = useSimplified();
  const opacity = state.opacity;
  const gone = opacity === 0;
  const file = useRef<HTMLInputElement>(null);
  const choosePicture = (): void => {
    file.current?.click();
  };

  return (
    <Section
      title="Fill"
      actions={
        gone ? (
          <IconButton
            label="Add a fill"
            icon={<PlusIcon />}
            press={() => {
              edit('lookOpacity', 100);
            }}
          />
        ) : simplified && opacity !== undefined ? (
          <IconButton
            label="Remove the fill"
            icon={<MinusIcon />}
            press={() => {
              edit('lookOpacity', 0);
            }}
          />
        ) : undefined
      }
    >
      {simplified && !gone && (
        <Swatches
          label="Fill"
          field="fill"
          value={state.fill}
          entries={FILLS}
          palette="Fill colors"
          prefix="Fill"
          set={(paint) => {
            edit('fill', paint);
          }}
        />
      )}
      {!simplified && dots && !gone && (
        <PageColours
          row={FILL_ROW}
          field="fill"
          value={state.fill}
          onPick={(paint) => {
            edit('fill', paint);
          }}
        />
      )}
      {!simplified && dots && !gone && (
        <div role="group" aria-label="Note colours" className="insp-dots">
          {FILLS.map((entry, index) => (
            <button
              key={entry.name}
              type="button"
              aria-label={`Fill ${entry.name}`}
              aria-pressed={state.fill === index}
              title={`${entry.name[0]?.toUpperCase() ?? ''}${entry.name.slice(1)}`}
              style={{ background: entry.color }}
              onClick={() => {
                edit('fill', index);
              }}
            />
          ))}
        </div>
      )}
      {!simplified && onPicture && (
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
      {!simplified && !gone && state.picture && (
        <PictureRow picture={state.picture} edit={edit} choose={choosePicture} />
      )}
      {!simplified && !gone && (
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

// A box's picture (docs/specs/shadow-and-image-fill.md, item 2): its thumbnail and its fit, whose
// menu also chooses another; − gives the fill's colour back
function PictureRow({
  picture,
  edit,
  choose,
}: {
  picture: PictureState;
  edit: Edit;
  choose: () => void;
}): ReactElement {
  const fit = picture.fit === 'mixed' ? 'Mixed' : picture.fit === 1 ? 'Contain' : 'Cover';

  return (
    <Row>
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
          { label: 'Picture…', choose },
        ]}
      />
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
