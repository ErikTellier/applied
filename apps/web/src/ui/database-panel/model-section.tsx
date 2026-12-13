// A table's or an enum's place in its model, in the side panel (docs/specs/database-model-
// pages.md, items 3, 9 and 11): the pages it is on, each a link that opens it there; on a view,
// Add related tables, Remove from page (as Delete does there) and Delete from model. Shown only
// when the model has views: a model of one page has nothing to say here.
import type { ReactElement } from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import type { DatabaseActions } from './database-actions.js';

/**
 * ModelSection
 *
 * Args:    editing, actions: the engine's; objectKey: the table or enum shown
 * Returns: its Pages line and its model's commands, or nothing for a model without views
 */
export function ModelSection({
  editing,
  actions,
  objectKey,
}: {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  objectKey: string;
}): ReactElement | null {
  const pages = actions.pagesOf?.(objectKey) ?? [];
  const related = actions.relatedCount?.() ?? 0;

  if (pages.length === 0) {
    return null;
  }

  return (
    <div className="dbp-model">
      <p className="dbp-model-pages" aria-label="Pages">
        <span className="dbp-heading">Pages</span>{' '}
        {pages.map((page, index) => (
          <span key={page.id}>
            {index > 0 && ' · '}
            {page.here ? (
              <span className="dbp-model-here">{page.title}</span>
            ) : (
              <button
                type="button"
                className="dbp-link"
                onClick={() => {
                  actions.showOn?.(page.id, objectKey);
                }}
              >
                {page.title}
              </button>
            )}
          </span>
        ))}
      </p>
      {actions.onView === true && related > 0 && (
        <button
          type="button"
          className="dbp-link"
          onClick={() => {
            actions.addRelated?.();
          }}
        >
          + Add related tables ({related})
        </button>
      )}
      <div className="dbp-model-deletes">
        {actions.onView === true && (
          <button
            type="button"
            className="dbp-link"
            onClick={() => {
              editing.deleteSelection();
            }}
          >
            Remove from page
          </button>
        )}
        <button
          type="button"
          className="dbp-danger"
          onClick={() => {
            if (actions.deleteFromModel) {
              actions.deleteFromModel();
            } else {
              editing.deleteSelection(true);
            }
          }}
        >
          Delete from model
        </button>
      </div>
    </div>
  );
}
