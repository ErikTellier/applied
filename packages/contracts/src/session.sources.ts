// Where each thing a recording names is made in the code (docs/specs/session-recorder.md, item 16): a span, a
// part of a frame, a route's answer. A finding says "writing in the database, 200 ms"; the one who corrects
// it, a developer or an agent, needs the function. Kept in one table, and held by a test: each file exists and
// holds the name, and no route of the server is missing (session.sources.spec.ts).

/**
 * Source
 *
 * Usage:  a place in the code.
 * Fields: file (from the repository's root); name (the function, or what to look for in it)
 */
export interface Source {
  file: string;
  name: string;
}

const RENDERER = 'apps/web/src/board/board-renderer.ts';
const BAKER = 'crates/applied-server/src/rebake.rs';
const MARKS = 'crates/applied-server/src/trace.rs';

// The steps marked by hand, and the parts of a frame's work (the columns of frames.bin)
const MADE: Record<string, Source> = {
  work: { file: RENDERER, name: 'draw' },
  draw: { file: RENDERER, name: 'draw' },
  layout: { file: 'apps/web/src/board/containers.ts', name: 'settled' },
  uploads: { file: RENDERER, name: 'uploadArrived' },
  texts: { file: 'apps/web/src/board/board-texts.ts', name: 'BoardTexts' },
  arrows: { file: RENDERER, name: 'drawArrows' },
  plots: { file: 'apps/web/src/board/board-plots.ts', name: 'BoardPlots' },
  'page interface': { file: 'apps/web/src/board/board-page.tsx', name: 'BoardPage' },
  'page paint': { file: 'apps/web/src/session/recorder.ts', name: 'hold' },
  decode: { file: 'apps/web/src/board/chunk-load.ts', name: 'loadChunk' },
  'open board': { file: 'apps/web/src/board/board-engine.ts', name: 'startBoard' },
  'open page': { file: 'apps/web/src/board/board-engine.ts', name: 'startBoard' },
  'db wait': { file: MARKS, name: 'held' },
  'db read': { file: MARKS, name: 'reading' },
  'db write': { file: MARKS, name: 'writing' },
  'recorder start': { file: 'apps/web/src/session/recorder.ts', name: 'startRecording' },
  'formulas calculate': { file: 'crates/applied-server/src/lines.rs', name: 'load_typed' },
  'bake chunks': { file: BAKER, name: 'bake_changes' },
  'bake thumbnails': { file: 'crates/applied-server/src/thumbs.rs', name: 'bake_thumbs' },
  'bake preview': { file: BAKER, name: 'bake_preview_again' },
  'version save': { file: 'crates/applied-server/src/versions.rs', name: 'copy_project' },
};

/** Whether a source is only where a step is marked, the same for every request: its route says more. */
export const isMark = ({ file }: Source): boolean => file === MARKS;

// The function that answers each route, by the file it is in
const ROUTES: Record<string, Record<string, string>> = {
  'crates/applied-server/src/agents/routes.rs': {
    'GET /v1/agents': 'agents_get',
    'PUT /v1/agents': 'agents_put',
    'POST /v1/agents/undo': 'agents_undo',
  },
  'crates/applied-server/src/http.rs': {
    'GET /v1/board': 'describe',
    'POST /v1/board/colours': 'colour',
    'POST /v1/board/groups': 'groups',
    'PUT /v1/board/title': 'title',
    'GET /v1/board/{version}/arrows/{rev}': 'arrows',
    'POST /v1/board/{version}/changes': 'change',
    'GET /v1/board/{version}/chunks/{cx}/{cy}/{rev}': 'chunk',
    'GET /v1/board/{version}/inside/{id}/{file}': 'inside_thumb',
    'GET /v1/board/{version}/preview/{file}': 'preview',
    'PUT /v1/notebook/order': 'order',
    'POST /v1/pages': 'page_create',
    'DELETE /v1/pages/{id}': 'page_delete',
    'PATCH /v1/pages/{id}': 'page_update',
    'GET /v1/pages/{id}/database': 'database_get',
    'GET /v1/pages/{id}/arrangement': 'arrangement_get',
    'GET /v1/pages/{id}/layers': 'layer_rows',
    'GET /v1/pages/{id}/layers/{what}': 'layer_facts',
    'GET /v1/project': 'project',
    'POST /v1/project/{action}': 'project_action',
    'GET /v1/search': 'find',
    'POST /v1/sections': 'section_create',
    'DELETE /v1/sections/{id}': 'section_delete',
    'PATCH /v1/sections/{id}': 'section_update',
    'GET /v1/versions': 'versions_list',
    'GET /v1/versions/{id}/view/{*rest}': 'version_view',
    'POST /v1/versions': 'version_save',
    'DELETE /v1/versions/{id}': 'version_delete',
    'POST /v1/versions/{id}/back': 'version_back',
  },
  'crates/applied-server/src/images.rs': {
    'POST /v1/images': 'upload',
    'GET /v1/images/{hash}': 'picture_info',
    'GET /v1/images/{hash}/{level}': 'picture_file',
  },
  'crates/applied-server/src/play.rs': {
    'PUT /v1/bricks/{id}/links': 'links_put',
    'GET /v1/bricks/{id}/variants': 'choices_get',
    'PUT /v1/pages/{id}/play-start': 'start_put',
    'GET /v1/play': 'play_get',
    'GET /v1/play/variants': 'variants_get',
  },
  'crates/applied-server/src/prefab_routes.rs': {
    'GET /v1/bricks/{id}/prefab': 'part',
    'POST /v1/bricks/{id}/prefab/{action}': 'act',
    'GET /v1/pages/{id}/prefabs': 'page',
    'GET /v1/prefabs': 'list',
    'POST /v1/prefabs': 'make',
    'POST /v1/prefabs/restore': 'restore',
    'DELETE /v1/prefabs/{id}': 'unmake',
    'PATCH /v1/prefabs/{id}': 'change',
    'GET /v1/prefabs/{id}/picture/{rev}': 'picture',
    'GET /v1/prefabs/{id}/template': 'template',
    'POST /v1/prefabs/{id}/variants': 'variant_add',
  },
  'crates/applied-server/src/variable_routes.rs': {
    'POST /v1/blocks': 'blocks_post',
    'GET /v1/links': 'links_get',
    'POST /v1/links': 'links_post',
    'POST /v1/numbers': 'numbers_post',
    'GET /v1/pages/{id}/colours': 'colours_get',
    'POST /v1/pages/{id}/recolour': 'recolour_post',
    'GET /v1/pages/{id}/uses': 'uses_get',
    'POST /v1/text-formulas': 'text_formula_post',
    'GET /v1/text-formulas/{id}': 'text_formula_get',
    'GET /v1/links/{kind}/{id}': 'link_get',
    'GET /v1/variables': 'variables_get',
    'POST /v1/variables': 'variables_post',
    'POST /v1/variables/curve': 'curve_post',
    'POST /v1/variables/find': 'find_post',
    'GET /v1/variables/sets': 'sets_get',
    'POST /v1/variables/trial': 'trial_post',
    'GET /v1/variables/{id}/bricks': 'variable_bricks',
  },
  'crates/applied-server/src/remarks.rs': {
    'GET /v1/remarks': 'remarks_get',
    'POST /v1/remarks': 'remark_post',
    'GET /v1/remarks/news': 'news_get',
    'PUT /v1/remarks/{id}': 'remark_put',
    'POST /v1/remarks/{id}/texts': 'answer_post',
    'PUT /v1/remark-texts/{id}': 'text_put',
    'DELETE /v1/remark-texts/{id}': 'text_delete',
  },
  'crates/applied-server/src/replace.rs': {
    'GET /v1/replace': 'replace_get',
    'POST /v1/replace': 'replace_post',
    'POST /v1/replace/undo': 'undo_post',
  },
};

const ANSWERS = new Map(
  Object.entries(ROUTES).flatMap(([file, routes]) =>
    Object.entries(routes).map(([route, name]): [string, Source] => [route, { file, name }]),
  ),
);

/** Every name the table knows, for the test that holds it. */
export const KNOWN: readonly (readonly [string, Source])[] = [...Object.entries(MADE), ...ANSWERS];

/**
 * sourceOf
 *
 * Args:    name: a span's, or a column's of frames.bin
 * Returns: where it is made; undefined for a name the table does not hold
 */
export const sourceOf = (name: string): Source | undefined =>
  (Object.hasOwn(MADE, name) ? MADE[name] : undefined) ?? ANSWERS.get(name);
