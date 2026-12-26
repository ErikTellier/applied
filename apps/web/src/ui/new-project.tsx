// The dialog of a new project (docs/specs/one-simple-app.md, item 13): its name, then what it starts from.
// A press on a start makes it at once, Enter in the name takes the first. The desktop app then asks where
// its file goes, the name filled in. Loaded as it is opened, outside the first script.
import { useState, type ReactElement } from 'react';
import type { NewPage } from '../api/project.js';
import { PROJECT_STARTS, type ProjectStart } from './project-starts.js';
import './shell/versions.css';
import './new-project.css';

const MAX_NAME = 120;

/**
 * NewProjectDialog
 *
 * Args:    onMake: the project asked for, with its name and its pages; onClose: the dialog closed
 * Returns: the dialog; the name takes the keyboard, Escape or a press outside closes it
 */
export function NewProjectDialog({
  onMake,
  onClose,
}: {
  onMake: (name: string, pages: readonly NewPage[]) => void;
  onClose: () => void;
}): ReactElement {
  const [name, setName] = useState('');
  const make = (start: ProjectStart): void => {
    onMake(name.trim(), start.pages);
    onClose();
  };

  return (
    <div
      className="versions-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        // The board's keys are not for a dialog
        event.stopPropagation();

        if (event.key === 'Escape') {
          onClose();
        }
      }}
    >
      <div className="versions-dialog" role="dialog" aria-modal="true" aria-label="New project">
        <h2>New project</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const [first] = PROJECT_STARTS;

            if (first) {
              make(first);
            }
          }}
        >
          <input
            className="versions-name"
            aria-label="Project name"
            placeholder="Its name"
            value={name}
            maxLength={MAX_NAME}
            // The dialog was opened to name the project: the field takes the keyboard
            autoFocus
            onChange={(event) => {
              setName(event.currentTarget.value);
            }}
          />
          <div className="project-starts" role="group" aria-label="Start from">
            {PROJECT_STARTS.map((start, at) => (
              <button
                key={start.name}
                // Enter in the name takes the first
                type={at === 0 ? 'submit' : 'button'}
                className="project-start"
                aria-label={start.name}
                onClick={
                  at === 0
                    ? undefined
                    : () => {
                        make(start);
                      }
                }
              >
                <strong>{start.name}</strong>
                <span>{start.pages.map(({ title }) => title).join(', ')}</span>
              </button>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
