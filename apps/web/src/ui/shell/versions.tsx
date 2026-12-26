// The project's versions in the window (docs/specs/variables-and-prefabs.md, step 6): "Save a
// version…" asks a name and saves one; "Versions…" lists them (name, day, size, an agent's marked),
// each opened to be looked at, gone back to after a confirmation, or deleted after one; and the bar
// a version's page shows, read only, from which what is copied is pasted in today's project. The
// dialogs are modal, over the whole window; Escape or Cancel closes them.
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import {
  MAX_VERSION_NAME,
  deleteVersion,
  fetchVersions,
  goBackTo,
  saveVersion,
  versionAddress,
  versionDay,
  versionSize,
  type ProjectVersion,
} from '../../api/versions.js';
import './versions.css';

/**
 * Dialog
 *
 * Args:    title: its title; wide: whether it takes the width of two columns; onClose: Escape, or a press
 *          outside it; children: its content
 * Returns: a modal dialog, over the whole window
 */
export function Dialog({
  title,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}): ReactElement {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  return (
    <div
      className="versions-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="versions-dialog"
        data-wide={wide || undefined}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/**
 * SaveVersionDialog
 *
 * Args:    onClose: the dialog closed; onSaved: a version saved (the dialog then closes)
 * Returns: the dialog that names a version and saves it; the field takes the keyboard, Enter saves
 */
export function SaveVersionDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved?: (version: ProjectVersion) => void;
}): ReactElement {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const save = (): void => {
    if (name.trim() === '' || saving) {
      return;
    }

    setSaving(true);
    setError(undefined);
    saveVersion(name.trim()).then(
      (version) => {
        onSaved?.(version);
        onClose();
      },
      (refused: unknown) => {
        setSaving(false);
        setError(refused instanceof Error ? refused.message : 'The version could not be saved.');
      },
    );
  };

  return (
    <Dialog title="Save a version" onClose={onClose}>
      <p className="versions-hint">
        The whole project as it is now: its pages, pictures and styles. You can look at it or go
        back to it later.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <input
          className="versions-name"
          aria-label="Version name"
          placeholder="Before the redesign"
          value={name}
          maxLength={MAX_VERSION_NAME}
          // The dialog was opened to name the version: the field takes the keyboard
          autoFocus
          disabled={saving}
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
        {error !== undefined && (
          <p className="versions-error" role="alert">
            {error}
          </p>
        )}
        <div className="versions-actions">
          <button type="button" className="versions-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="versions-button versions-primary"
            disabled={name.trim() === '' || saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// What a row of the list asks before it acts
type Asking = { id: number; what: 'back' | 'delete' } | undefined;

/**
 * VersionsDialog
 *
 * Args:    onClose: the dialog closed; onSave: "Save a version…" pressed in it
 * Returns: the list of the project's versions, the latest first: each opened (its page, read
 *          only), gone back to or deleted, the last two after a confirmation in its row
 */
export function VersionsDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: () => void;
}): ReactElement {
  const [versions, setVersions] = useState<ProjectVersion[]>();
  const [asking, setAsking] = useState<Asking>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const load = (): void => {
    fetchVersions().then(setVersions, () => {
      setError('The versions could not be read.');
    });
  };

  useEffect(load, []);

  const act = (work: Promise<unknown>, then: () => void): void => {
    setBusy(true);
    setError(undefined);
    work.then(
      () => {
        setBusy(false);
        setAsking(undefined);
        then();
      },
      (refused: unknown) => {
        setBusy(false);
        setError(refused instanceof Error ? refused.message : 'That did not work.');
      },
    );
  };

  return (
    <Dialog title="Versions" onClose={onClose}>
      <div className="versions-head">
        <p className="versions-hint">
          Open a version to look at it and copy from it; going back to one saves today’s project as
          a version first.
        </p>
        <button type="button" className="versions-button" onClick={onSave}>
          Save a version…
        </button>
      </div>
      {error !== undefined && (
        <p className="versions-error" role="alert">
          {error}
        </p>
      )}
      {versions === undefined && error === undefined && <p className="versions-hint">Reading…</p>}
      {versions?.length === 0 && <p className="versions-empty">No version saved yet.</p>}
      {versions !== undefined && versions.length > 0 && (
        <ul className="versions-list" aria-label="Versions">
          {versions.map((version) => (
            <li key={version.id} className="versions-row">
              <div className="versions-row-text">
                <span className="versions-row-name">{version.name}</span>
                <span className="versions-row-facts">
                  {versionDay(version.made)} · {versionSize(version.size)}
                  {version.by === 'agent' ? ' · by an agent' : ''}
                </span>
              </div>
              {asking?.id === version.id ? (
                <div className="versions-row-ask">
                  <span>
                    {asking.what === 'back'
                      ? 'Go back? Today’s project is saved as a version first.'
                      : 'Delete it? Its copy is gone for good.'}
                  </span>
                  <button
                    type="button"
                    className={`versions-button ${asking.what === 'delete' ? 'versions-danger' : 'versions-primary'}`}
                    disabled={busy}
                    onClick={() => {
                      if (asking.what === 'back') {
                        // Every open page loads again once the project is the version's
                        act(goBackTo(version.id), () => {
                          window.location.assign('/');
                        });
                      } else {
                        act(deleteVersion(version.id), load);
                      }
                    }}
                  >
                    {asking.what === 'back' ? 'Go back' : 'Delete'}
                  </button>
                  <button
                    type="button"
                    className="versions-button"
                    disabled={busy}
                    onClick={() => {
                      setAsking(undefined);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="versions-row-actions">
                  <a className="versions-button" href={versionAddress(version.id)}>
                    Open
                  </a>
                  <button
                    type="button"
                    className="versions-button"
                    onClick={() => {
                      setAsking({ id: version.id, what: 'back' });
                    }}
                  >
                    Go back to it…
                  </button>
                  <button
                    type="button"
                    className="versions-button"
                    aria-label={`Delete ${version.name}`}
                    onClick={() => {
                      setAsking({ id: version.id, what: 'delete' });
                    }}
                  >
                    Delete…
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="versions-actions">
        <button type="button" className="versions-button" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

/**
 * VersionBar
 *
 * Args:    id: the version the page shows
 * Returns: the bar along the top of a version's page: which version, that it is read only and how
 *          to copy from it, the way back to today's project, and going back to this version
 */
export function VersionBar({ id }: { id: number }): ReactElement {
  const [version, setVersion] = useState<ProjectVersion>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetchVersions().then(
      (versions) => {
        setVersion(versions.find((one) => one.id === id));
      },
      () => undefined,
    );
  }, [id]);

  const name = version === undefined ? 'A version' : `“${version.name}”`;

  return (
    <div className="version-bar" role="status" aria-label="Version shown">
      <span className="version-bar-text">
        <strong>{name}</strong>
        {version !== undefined && ` of ${versionDay(version.made)}`}, read only. Copy what you need
        (Ctrl+A, Ctrl+C for a whole page), then paste it in today’s project.
      </span>
      {error !== undefined && <span className="versions-error">{error}</span>}
      {asking ? (
        <>
          <span>Go back to it? Today’s project is saved as a version first.</span>
          <button
            type="button"
            className="versions-button versions-primary"
            onClick={() => {
              goBackTo(id).then(
                () => {
                  window.location.assign('/');
                },
                (refused: unknown) => {
                  setError(refused instanceof Error ? refused.message : 'That did not work.');
                },
              );
            }}
          >
            Go back
          </button>
          <button
            type="button"
            className="versions-button"
            onClick={() => {
              setAsking(false);
            }}
          >
            Cancel
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="versions-button"
            onClick={() => {
              setAsking(true);
            }}
          >
            Go back to this version…
          </button>
          <a className="versions-button versions-primary" href="/">
            Today’s project
          </a>
        </>
      )}
    </div>
  );
}
