// The models' side of the API (docs/specs/database-model-pages.md): one database model kept on
// several pages, its main page and its views. The server keeps the copies of an object equal; the
// front reads the model to offer its tables on a view, and deletes an object from every page at
// once through `remove`, given back by `restore` on undo.

/** A page of a model: its id, title and region (the main page first). */
export interface ModelPage {
  id: number;
  title: string;
  region: number;
}

/** Where a copy of an object is: its page and its brick's (or arrow's) id there. */
export interface ModelCopy {
  page: number;
  id: number;
}

/** An object of a model (a table, an enum): its key, role, name, look, definition and copies. */
export interface ModelObject {
  key: number;
  role: number;
  name: string;
  color: number;
  width: number;
  height: number;
  text: string;
  copies: ModelCopy[];
}

/** A relation of a model: its key, the keys of its two tables, its definition and copies. */
export interface ModelRelation {
  key: number;
  from: number | null;
  to: number | null;
  text: string;
  startHead: number;
  endHead: number;
  copies: ModelCopy[];
}

/** A model as the API answers it: its main page's id, its pages, objects and relations. */
export interface Model {
  id: number;
  pages: ModelPage[];
  objects: ModelObject[];
  relations: ModelRelation[];
}

/**
 * readModel
 *
 * Args:    page: the id of any page of the model, main page or view
 * Returns: the model, or undefined when the page is not a Database page
 * Purpose: what a view offers to place, and where each object is shown.
 */
export async function readModel(page: number): Promise<Model | undefined> {
  const response = await fetch(`/v1/models/${String(page)}`);

  if (response.status === 404) {
    return undefined;
  }

  if (!response.ok) {
    throw new Error(`GET /v1/models/${String(page)} answered ${String(response.status)}`);
  }

  return (await response.json()) as Model;
}

/**
 * removeFromModel
 *
 * Args:    page: a page of the model; what: the objects' keys or the ids of bricks (whose keys the
 *          server reads, even when already deleted), and the page left alone (`except`, the one
 *          deleting its own copies in its own step)
 * Returns: the changes that give the copies back, for the undo
 * Purpose: Delete from model (item 11): an object leaves every page at once.
 */
export async function removeFromModel(
  page: number,
  what: { keys?: number[]; bricks?: number[]; except?: number },
): Promise<unknown[]> {
  const answer = await post<{ restore?: unknown[] }>(`/v1/models/${String(page)}/remove`, what);

  return answer.restore ?? [];
}

/**
 * restoreToModel
 *
 * Args:    page: a page of the model; changes: what removeFromModel answered
 * Returns: nothing once saved
 * Purpose: the undo of removeFromModel.
 */
export async function restoreToModel(page: number, changes: unknown[]): Promise<void> {
  await post(`/v1/models/${String(page)}/restore`, { changes });
}

// A POST of JSON: its JSON answer
async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(`POST ${url} answered ${String(response.status)}`);
  }

  return (await response.json()) as T;
}
