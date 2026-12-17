// The inspector's "Prefab" section (docs/specs/variables-and-prefabs.md, items 26, 27 and 31), shown
// above the selection's inspector when the brick selected is a prefab's copy or original.
// For a copy: its prefab's name, how many changes it holds, its variant chosen by one list per
// property, Go to the original, Give back, Give my changes to the original, Detach, then each
// changed field with its dot and a press that gives back that field alone.
// For an original: the prefab's name and group, its copies' count, its variant's properties and
// values, and Add a variant.
import { useState, type ReactElement } from 'react';
import type { PartInfo, Prefab } from '../../api/prefabs.js';
import { Section } from './controls.js';

/**
 * PrefabSectionProps
 *
 * Usage:  the section's props: what the brick selected is, and what its presses call
 *   - info:          the selection's part (PrefabActions' state.info)
 *   - onGoToOriginal, onGiveBack (a field, or all), onPush, onDetach: a copy's actions
 *   - onVariant:     a copy's property set to a value: the variant that has it chosen
 *   - onChange:      the prefab renamed, regrouped, or its properties and values changed
 *   - onAddVariant:  a new variant made beside the original
 */
export interface PrefabSectionProps {
  info: PartInfo | undefined;
  onGoToOriginal: () => void;
  onGiveBack: (field?: string) => void;
  onPush: () => void;
  onDetach: () => void;
  onVariant: (property: number, value: string) => void;
  onChange: (
    prefab: number,
    change: {
      name?: string;
      group?: string;
      properties?: string[];
      values?: Record<string, string[]>;
    },
  ) => void;
  onAddVariant: () => void;
}

// A field that keeps its text while typed and gives it on Enter or when left
function Committed({
  label,
  value,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onCommit: (value: string) => void;
}): ReactElement {
  const [text, setText] = useState<string | undefined>(undefined);
  const commit = (): void => {
    if (text !== undefined && text.trim() !== value) {
      onCommit(text.trim());
    }

    setText(undefined);
  };

  return (
    <label className="insp-field">
      <input
        aria-label={label}
        value={text ?? value}
        placeholder={placeholder}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setText(undefined);
          }

          // The board's shortcuts never take the keys typed here
          event.stopPropagation();
        }}
      />
    </label>
  );
}

// The values a property takes across the prefab's variants, in their first order
function valuesOf(prefab: Prefab, property: number): string[] {
  const values: string[] = [];

  for (const variant of prefab.variants) {
    const value = variant.values[property];

    if (value !== undefined && !values.includes(value)) {
      values.push(value);
    }
  }

  return values;
}

// The fields whose name is no word of the inspector's
const FIELD_NAMES: Partial<Record<string, string>> = {
  pressLink: 'link on press',
  hoverLink: 'link on hover',
};

// "1 change", "3 changes"
const changesText = (count: number): string =>
  count === 0 ? 'No change' : count === 1 ? '1 change' : `${String(count)} changes`;

/**
 * PrefabSection
 *
 * Args:    see PrefabSectionProps
 * Returns: the section, or nothing when the brick selected is neither a copy nor an original
 */
export function PrefabSection(props: PrefabSectionProps): ReactElement | null {
  const { info } = props;

  if (!info || info.role === 'none') {
    return null;
  }

  return info.role === 'copy' ? (
    <CopySection {...props} info={info} />
  ) : (
    <OriginalSection {...props} info={info} />
  );
}

function CopySection({
  info,
  onGoToOriginal,
  onGiveBack,
  onPush,
  onDetach,
  onVariant,
}: PrefabSectionProps & { info: Extract<PartInfo, { role: 'copy' }> }): ReactElement {
  const prefab = info.prefab;
  const fields = info.changed.flatMap((one) => one.fields);
  const unique = [...new Set(fields)];

  return (
    <Section title="Prefab" label="Prefab">
      <div className="insp-row prefab-head">
        <span className="prefab-diamond" aria-hidden="true">
          ◇
        </span>
        <span className="prefab-title">{prefab?.name ?? 'Prefab'}</span>
        <span className="prefab-role">Copy</span>
        <span className="insp-grow" />
        <span className="prefab-changes" aria-label="Changes">
          {changesText(info.changes)}
        </span>
      </div>
      {prefab?.properties.map((property, index) => (
        <label key={property} className="insp-row prefab-property">
          <span className="prefab-property-name">{property}</span>
          <select
            className="insp-field"
            aria-label={property}
            value={info.variant[index] ?? ''}
            onChange={(event) => {
              onVariant(index, event.target.value);
            }}
          >
            {valuesOf(prefab, index).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="insp-row prefab-actions">
        <button type="button" className="insp-text-button" onClick={onGoToOriginal}>
          Go to the original
        </button>
        <button type="button" className="insp-text-button" onClick={onDetach}>
          Detach
        </button>
      </div>
      {info.changes > 0 && (
        <>
          <div className="insp-row prefab-actions">
            <button
              type="button"
              className="insp-text-button"
              onClick={() => {
                onGiveBack();
              }}
            >
              Give back
            </button>
            <button type="button" className="insp-text-button" onClick={onPush}>
              Give my changes to the original
            </button>
          </div>
          <ul className="prefab-fields" aria-label="Changed fields">
            {unique.map((field) => (
              <li key={field} className="prefab-field">
                <span className="prefab-dot" aria-hidden="true" />
                <span className="prefab-field-name">{FIELD_NAMES[field] ?? field}</span>
                <button
                  type="button"
                  className="insp-text-button"
                  aria-label={`Give back ${FIELD_NAMES[field] ?? field}`}
                  onClick={() => {
                    onGiveBack(field);
                  }}
                >
                  Give back
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function OriginalSection({
  info,
  onChange,
  onAddVariant,
}: PrefabSectionProps & { info: Extract<PartInfo, { role: 'original' }> }): ReactElement | null {
  const prefab = info.prefab;

  if (!prefab) {
    return null;
  }

  const brick = String(info.brick);
  const copies = prefab.copies === 1 ? '1 copy' : `${String(prefab.copies)} copies`;
  // A property's value in each variant, this one's changed
  const values = (index: number, value: string): Record<string, string[]> => ({
    [brick]: prefab.properties.map((_, at) => (at === index ? value : (info.variant[at] ?? ''))),
  });

  return (
    <Section title="Prefab" label="Prefab">
      <div className="insp-row prefab-head">
        <span className="prefab-diamond" aria-hidden="true">
          ◆
        </span>
        <span className="prefab-title">Original</span>
        <span className="insp-grow" />
        <span className="prefab-changes">{copies}</span>
      </div>
      <div className="insp-row">
        <Committed
          label="Prefab name"
          value={prefab.name}
          onCommit={(name) => {
            if (name !== '') {
              onChange(prefab.id, { name });
            }
          }}
        />
      </div>
      <div className="insp-row">
        <Committed
          label="Prefab group"
          value={prefab.group}
          placeholder="Group"
          onCommit={(group) => {
            onChange(prefab.id, { group });
          }}
        />
      </div>
      {prefab.properties.map((property, index) => (
        <div
          key={`${property}-${String(index)}`}
          className="insp-row"
          role="group"
          aria-label={`Property ${String(index + 1)}`}
        >
          <Committed
            label={`Property ${String(index + 1)} name`}
            value={property}
            onCommit={(name) => {
              if (name !== '') {
                onChange(prefab.id, {
                  properties: prefab.properties.map((one, at) => (at === index ? name : one)),
                });
              }
            }}
          />
          <Committed
            label={`${property} value`}
            value={info.variant[index] ?? ''}
            onCommit={(value) => {
              if (value !== '') {
                onChange(prefab.id, {
                  properties: prefab.properties,
                  values: values(index, value),
                });
              }
            }}
          />
        </div>
      ))}
      <div className="insp-row prefab-actions">
        <button type="button" className="insp-text-button" onClick={onAddVariant}>
          Add a variant
        </button>
        {prefab.properties.length > 0 && prefab.properties.length < 3 && (
          <button
            type="button"
            className="insp-text-button"
            onClick={() => {
              onChange(prefab.id, {
                properties: [
                  ...prefab.properties,
                  `Property ${String(prefab.properties.length + 1)}`,
                ],
              });
            }}
          >
            Add a property
          </button>
        )}
      </div>
    </Section>
  );
}
