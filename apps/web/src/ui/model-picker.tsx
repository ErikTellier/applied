// The table picker of a view (docs/specs/database-model-pages.md, item 8): the model's tables and
// enums that are not on the page, by name, with their colour and column count, filtered as a name
// is typed; ↑ ↓ move, Space ticks, Enter adds the ticked ones (the active one when none is
// ticked), Escape closes. And the question asked before a delete from the model (item 11).
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { BRICK_COLORS } from '@applied/contracts/brick';
import type { Model } from '../api/models.js';
import { columnCount, missingObjects } from '../diagrams/database-model-pages.js';

/**
 * ModelPicker
 *
 * Args:    model: the page's model; page: the view's id; onAdd: the keys ticked, to place;
 *          onClose: closed without adding
 * Returns: the popover over the board
 */
export function ModelPicker({
  model,
  page,
  onAdd,
  onClose,
}: {
  model: Model;
  page: number;
  onAdd: (keys: number[]) => void;
  onClose: () => void;
}): ReactElement {
  const [query, setQuery] = useState('');
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const missing = useMemo(() => missingObjects(model, page), [model, page]);
  const shown = missing.filter((object) =>
    object.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const current = shown[Math.min(active, shown.length - 1)];

  useEffect(() => {
    field.current?.focus();
  }, []);

  const toggle = (key: number): void => {
    const next = new Set(ticked);

    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }

    setTicked(next);
  };
  const add = (): void => {
    const keys = ticked.size > 0 ? [...ticked] : current ? [current.key] : [];

    if (keys.length > 0) {
      onAdd(keys);
    }
  };

  return (
    <div
      className="model-picker"
      role="dialog"
      aria-label="Add from model"
      data-testid="model-picker"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive(Math.max(0, Math.min(shown.length - 1, active + step)));
        } else if (event.key === ' ' && current) {
          event.preventDefault();
          toggle(current.key);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          add();
        }
      }}
    >
      <input
        ref={field}
        type="search"
        placeholder="Find a table"
        aria-label="Find a table"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
      />
      {missing.length === 0 ? (
        <p className="model-picker-empty">Every table of the model is on this page.</p>
      ) : (
        <ul aria-label="Tables of the model">
          {shown.map((object) => {
            const columns = columnCount(object);

            return (
              <li
                key={object.key}
                className={object === current ? 'model-picker-active' : undefined}
              >
                <label>
                  <input
                    type="checkbox"
                    checked={ticked.has(object.key)}
                    onChange={() => {
                      toggle(object.key);
                    }}
                  />
                  <span
                    className="model-picker-dot"
                    aria-hidden="true"
                    style={{
                      background: `#${(BRICK_COLORS[object.color] ?? BRICK_COLORS[0]).toString(16).padStart(6, '0')}`,
                    }}
                  />
                  {object.name}
                  <span className="model-picker-count">
                    {columns === undefined ? 'enum' : `${String(columns)} columns`}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="model-picker-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="model-primary"
          disabled={ticked.size === 0 && !current}
          onClick={add}
        >
          {ticked.size > 1 ? `Add ${String(ticked.size)}` : 'Add'}
        </button>
      </div>
    </div>
  );
}

/**
 * ModelAsk
 *
 * Args:    message: the question ("Delete payments from the model? It is on Shop and Billing.");
 *          onAnswer: Delete (true) or Cancel (false)
 * Returns: the question over the board, Delete focused
 */
export function ModelAsk({
  message,
  onAnswer,
}: {
  message: string;
  onAnswer: (yes: boolean) => void;
}): ReactElement {
  const yes = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    yes.current?.focus();
  }, []);

  return (
    <div
      className="model-ask"
      role="alertdialog"
      aria-label="Delete from model"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onAnswer(false);
        }
      }}
    >
      <p>{message}</p>
      <div className="model-picker-buttons">
        <button
          type="button"
          onClick={() => {
            onAnswer(false);
          }}
        >
          Cancel
        </button>
        <button
          ref={yes}
          type="button"
          className="model-danger"
          onClick={() => {
            onAnswer(true);
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
