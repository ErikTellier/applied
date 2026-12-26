// The PixiJS side of the engine (docs/specs/engine-optimisation.md, Front), as a game renders a
// streamed world: the preview atlas at once, the chunks of squares streamed in by a worker, the
// nearest to the view first, each uploaded to the GPU once (4 ms of uploads a frame at most) and
// drawn by instancing, one draw call a chunk; their texts over them, a cell at a time, once
// readable (board-texts.ts). The zoom picks the level of detail (levels.ts). A frame is
// drawn only when the view, the size or the data change. As a game loads its level while its
// engine starts, the preview, the worker and the first chunks are asked for before PixiJS is
// initialised, the network working while it does. PixiJS's WebGL renderer is built directly, in
// the page's first script: no Application, whose renderer, events, accessibility and DOM
// extensions are each fetched on demand, a cascade of requests the board needs none of; the
// renderer draws the stage itself, as a game's loop does. The live layer (docs/specs/live-layer.md)
// draws the bricks changed since the last bake over the chunks, their baked copies hidden; every
// 2 s while the page is visible the description is asked again, bringing the other pages'
// changes and the chunks baked again, swapped in as they arrive. One level is drawn at a time
// (docs/specs/portals.md): the board, or the inside of the portal the view is in; each portal of
// the level shows its inside's thumbnail (board-portals.ts).
import { MAX_ORDER, SHAPE_FRAME, SHAPE_STROKE } from '@applied/contracts/brick';
import { STROKE_HIGHLIGHTER } from '@applied/contracts/stroke';
import type { BrickFields } from '@applied/contracts/change';
import { BOARD_BACKGROUND, CHUNK_SIZE } from '@applied/contracts/chunk';
import {
  Container,
  Mesh,
  RenderTexture,
  Sprite,
  Texture,
  WebGLRenderer,
  type Geometry,
  type GlProgram,
  type Shader,
} from 'pixi.js';
// PixiJS builds its uniforms' and shaders' upload code with `new Function`, which the page's
// content policy forbids (no 'unsafe-eval', crates/applied-server/src/site.rs): this swaps in its
// precompiled paths, before the first renderer is built.
import 'pixi.js/unsafe-eval';
import {
  chunkUrl,
  ChangesRefused,
  fetchArrows,
  fetchDescriptionSince,
  type BoardDescription,
  type ChunkPlace,
} from '../api/client.js';
import {
  createBricksKit,
  createChunkMesh,
  destroyChunkMesh,
  createLiveMesh,
  LIVE_INSTANCE_BYTES,
  setLiveInstances,
  updateChunkInstances,
  pictureFillProgram,
  styledProgram,
  type BricksKit,
} from './board-bricks.js';
import { boardPaints, FILL_ROW } from './palette-glsl.js';
import { ArrowCreation, type BricksNear } from './arrow-creation.js';
import { ArrowLabels } from './arrow-labels.js';
import { createArrowsMesh, setArrowInstances, setArrowsOrigin } from './board-arrows.js';
import type { BoardBackdrop, PageParts } from './board-backdrop.js';
import type { BoardEffects } from './board-effects.js';
import { showsEffects } from './effect-kinds.js';
import type { EffectsSource } from './effects.js';
import { BoardIcons } from './board-icons.js';
import { BoardImages } from './board-images.js';
import type { BoardDatabase } from '../database/board-database.js';
import type { BoardPlots } from './board-plots.js';
import type { BoardSurfaces } from './board-surfaces.js';
import { UploadsLayer } from './uploads-layer.js';
import {
  createStrokeMesh,
  createStrokesKit,
  destroyStrokeMesh,
  setStrokeVertices,
  updateStrokeVertices,
  type StrokesKit,
} from './board-strokes.js';
import { Pencil } from './pencil.js';
import {
  holdStrokes,
  keepStroke,
  pointsOf,
  StrokeStrip,
  STROKE_VERTEX_BYTES,
  type ChunkStrokes,
} from './stroke-shape.js';
import { createGlyphsKit } from './board-glyphs.js';
import { ARROW_INSTANCE_FLOATS, KIND_NONE, smallestLabel } from './arrows.js';
import { BoardEditor } from './board-editor.js';
import { BoardGrid } from './board-grid.js';
import type { NotebookPage } from '../api/notebook.js';
import { ARROWS, DRAW, END, LAYOUT, PLOTS, REST, TEXTS, UPLOADS, probe } from '../session/probe.js';
import { DEFAULT_LOOK, mix, pageLook, type PageLook } from './page-look.js';
import type { LinkPages } from './link-list.js';
import { plotCode, surfaceCode, untilLoaded, withPlots } from './plot-code.js';
import { BoardTexts } from './board-texts.js';
import { cutPreview, loadPreview } from './board-tiles.js';
import { installBrickFont, type BrickFont } from './brick-font.js';
import { openingView, visibleRect, type Point, type View, type Viewport } from './camera.js';
import {
  createChunkLoader,
  UnreadableChunk,
  type ChunkLoader,
  type LoadedChunk,
} from './chunk-load.js';
import { nextChunks } from './chunk-queue.js';
import { chunkKey, INSTANCE_BYTES } from './gpu-layout.js';
import { frameWork, SQUARES_MIN_SCALE, type Place } from './levels.js';
import { boardClips } from './clips-glsl.js';
import { StyledLayer } from './board-styled.js';
import { boardPrograms } from './board-programs.js';
import { boardStyles } from './styles-glsl.js';
import { brickAt, bricksMeeting, bricksWithin, type Hit, type HitSource } from './hit-test.js';
import type { ClipTable } from './clips.js';
import { Saver } from './leaving.js';
import type { LeavingBlock } from '../api/client.js';
import { LiveLayer, writeLiveInstance } from './live-layer.js';
import type { Rect } from './rect.js';
import { Creation } from './creation.js';
import { Selection } from './selection.js';
import {
  quickPlace,
  searchArea,
  type ConnectBox,
  type Place as QuickPlace,
} from './quick-connect.js';
import { SelectionOverlay } from './selection-overlay.js';
import { History } from './history.js';
import { HtmlTexts, type TextsMode } from './html-texts.js';
import type { BlockDesk } from './blocks.js';
import type { TextEditor } from './text-editor.js';
import type { Measure } from './text-layout.js';
import { unturned } from './rotation.js';
import { ENTER_FADE_MS, InsideTable, spaceOf } from './insides.js';
import { BoardPortals, type CardPage } from './board-portals.js';
import { boardVariables } from './variables.js';
import { FrameGate } from './frame-gate.js';

/** How often an open page asks for the board's description again, in ms. */
const SYNC_EVERY_MS = 2_000;

// How long after the board's start the programs it has not drawn with yet are made, in ms
const WARM_PROGRAMS_MS = 1_000;

/**
 * The User Timing marks the renderer leaves, once each, for the benchmark: at the frame where every
 * preview has arrived, and at the frame where every chunk is on the GPU.
 */
const PREVIEW_MARK = 'board:preview';
const SQUARES_MARK = 'board:squares';
/** The mark left at the first frame drawn with the arrows' first snapshot routed (docs/specs/arrows.md). */
const ARROWS_MARK = 'board:arrows';

// The time a frame may spend uploading chunks: well within its 16.7 ms
const UPLOAD_BUDGET_MS = 4;

/**
 * RenderStats
 *
 * Usage:  what the last frame drew and what is loaded, for the stats overlay.
 * Fields:
 *   - mode:                         'tiles' below 1/64 px per unit, else 'squares'
 *   - drawnSquares, totalSquares:   the squares of the chunks drawn, and of the board
 *   - drawnTexts:                   the texts drawn
 *   - textsMode, htmlTexts:         who draws the texts (docs/specs/html-texts.md), and the
 *                                   texts the browser draws
 *   - loadedChunks, totalChunks:    the chunks on the GPU, and of the board
 *   - loadedObjects:                the bricks of the chunks on the GPU
 *   - drawnTiles:                   the preview tiles drawn
 *   - drawCalls:                    the draw calls of the frame: a chunk each, one for the
 *                                   tiles (one atlas, one batch)
 *   - gpuBytes:                     the GPU memory of the squares and the tiles
 *   - tileBytes:                    the tiles' part of it
 *   - imageBytes, imagesTextured:   the pictures' textures held, in bytes, and the pictures drawn
 *                                   with theirs this frame (docs/specs/images.md)
 *   - iconsDrawn, iconCells:        the icons drawn this frame, and the atlas's cells held
 *                                   (docs/specs/icon-library.md)
 *   - waitingChunks:                the chunks asked for or to ask for, not yet on the GPU
 *   - gridAlpha:                    the dots' opacity, 0 when hidden
 *   - drawMs, drawAt:               the time the last draw() took, and when it ended
 *                                   (performance.now())
 *   - previewAt, squaresAt:         the times of the two marks since the navigation, once left
 *   - liveBricks, pendingChanges:   the bricks of the live layer, and those whose change is not
 *                                   saved yet
 *   - frames, asleep:               the frames drawn since the start, and whether the engine
 *                                   sleeps under a variables page (docs/specs/variables-pages.md)
 */
export interface RenderStats {
  mode: 'tiles' | 'squares';
  drawnSquares: number;
  totalSquares: number;
  drawnTexts: number;
  textsMode: TextsMode;
  htmlTexts: number;
  loadedChunks: number;
  totalChunks: number;
  loadedObjects: number;
  drawnTiles: number;
  drawCalls: number;
  gpuBytes: number;
  imageBytes: number;
  imagesTextured: number;
  iconsDrawn: number;
  iconCells: number;
  liveBricks: number;
  pendingChanges: number;
  tileBytes: number;
  waitingChunks: number;
  gridAlpha: number;
  drawMs: number;
  drawAt: number;
  previewAt: number | undefined;
  squaresAt: number | undefined;
  frames: number;
  asleep: boolean;
}

/**
 * BoardRenderer
 *
 * Usage:  `await BoardRenderer.create(host, board, onResize)` draws the board in a canvas filling
 * `host`; then setView() on every move or zoom, and destroy() when the page goes. Rejects when the
 * browser cannot give a WebGL context. Its loads start at once, before its canvas is ready.
 */
export class BoardRenderer {
  readonly stats: RenderStats;
  private view: View;
  // The frames asked for, none while the engine sleeps (frame-gate.ts)
  private readonly frames = new FrameGate(() => {
    this.draw();
  });
  // The first frame after a sleep uploads every chunk arrived meanwhile, whatever its budget
  private uploadAll = false;
  // Whether bricks baked during a gesture wait for its end to leave the live layer
  private settleLater = false;
  // Once PixiJS is initialised: frames are drawn, the host's size followed
  private ready = false;
  private observer: ResizeObserver | undefined;
  // Stops following the screen's density (followDensity)
  private stopDensity: (() => void) | undefined;
  private readonly stage = new Container();
  // The portals the page knows (docs/specs/portals.md), built again when the description or the
  // frames change; their thumbnails
  readonly insides = new InsideTable();
  private insidesChunks = -1;
  private insidesFrameEdits = -1;
  private insidesBoard: BoardDescription | undefined;
  readonly portals: BoardPortals;
  /**
   * Rectangles whose chunks are asked for after the view's: the inside of a portal being flown
   * into, so that its contents are there at the swap.
   */
  prefetch: readonly Rect[] = NO_RECTS;
  // When the fade of a swap in by the zoom began (docs/specs/portal-zoom.md, item 5); -Infinity
  // for none
  private fadeStart = Number.NEGATIVE_INFINITY;
  // The background's colour now (tintBackground)
  private background = BOARD_BACKGROUND;
  // The pages' looks by their region, those that have settings (docs/specs/page-settings.md)
  private readonly looks = new Map<number, PageLook>();
  // The notebook's pages, and what their cards say of them, by their region
  // (docs/specs/page-cards-names.md)
  private pages: readonly NotebookPage[] = [];
  private readonly cardPages = new Map<number, CardPage>();
  private readonly stopCounting: () => void;
  private readonly tileLayer = new Container();
  private readonly squareLayer = new Container();
  private readonly texts = new BoardTexts();
  private readonly abort = new AbortController();
  private readonly kit: BricksKit;
  private readonly strokesKit: StrokesKit;
  // The pictures (docs/specs/images.md), drawn over the bricks at their depths
  private readonly images: BoardImages;
  // The blocks' plots (docs/specs/plots-and-algebra.md): their place among the layers, and what draws them once
  // its code is there (plot-code.ts)
  private readonly plotLayer = new Container();
  private plots: BoardPlots | undefined;
  // The tables of a page (docs/specs/database-diagram.md), once the engine has them
  private tables: BoardDatabase | undefined;
  private surfaces: BoardSurfaces | undefined;
  private readonly icons: BoardIcons;
  /** The pictures being added: their waiting boxes, the drop outline, the messages. */
  readonly uploads: UploadsLayer;
  private readonly loader: ChunkLoader;
  // The chunks: waiting to be asked for, loading, arrived (to upload), and on the GPU with their
  // revisions
  private pending: ChunkPlace[];
  // Those that failed at the revision the board gives: nothing changes before it is read again
  private refused: ChunkPlace[] = [];
  private inFlight = 0;
  private readonly arrived: { key: string; place: ChunkPlace; chunk: LoadedChunk }[] = [];
  private readonly loaded = new Set<string>();
  private readonly loadedRevs = new Map<string, number>();
  // The chunks loading or arrived, not yet on the GPU, at the last revision asked for
  private readonly loading = new Map<string, number>();
  // Each chunk on the GPU: its bricks' mesh and its strokes' (pens, then highlighters, those it
  // holds; docs/specs/pencil.md)
  private readonly meshes = new Map<
    string,
    {
      place: Place;
      mesh: Mesh<Geometry, Shader>;
      strokes: Mesh<Geometry, Shader>[];
      count: number;
      bytes: number;
    }
  >();
  // The live layer, its mesh, and the editing API over it
  readonly live: LiveLayer;
  private liveMesh: Mesh<Geometry, Shader> | undefined;
  // The bricks drawn with a style past their columns (docs/specs/inspector-looks.md)
  private readonly styled: StyledLayer;
  // The shadows and the blurs (docs/specs/inspector-looks.md, step 2): a mesh a chunk that has some,
  // and the live bricks', drawn only while one of them has one; their code loaded at the first one,
  // the chunks read meanwhile waiting for it
  private effects: BoardEffects | undefined;
  private effectsAsked = false;
  // Whether the frame blurs what lies behind some boxes
  private blurred = false;
  private programsTimer: number | undefined;
  private readonly effectLayers = { bodies: new Container(), shadows: new Container() };
  private readonly effectsWaiting = new Map<
    string,
    {
      cx: number;
      cy: number;
      chunk: EffectsSource;
      frames: Float32Array | undefined;
      styles: ReadonlyMap<number, number> | undefined;
    }
  >();
  // The blur of what lies behind a box, its code loaded at the first one, and the page as it draws it
  private backdrop: BoardBackdrop | undefined;
  private backdropAsked = false;
  private pageParts: PageParts | undefined;
  // The brick being drawn with a shape's tool (creation.ts): one instance drawn by the bricks' own
  // shader, so it shows during the drag the shape, look, fill and border the brick takes at the
  // release; written again only when the drag moved it
  private readonly drawingInstance = new Float32Array(LIVE_INSTANCE_BYTES / 4);
  private drawingMesh: Mesh<Geometry, Shader> | undefined;
  private drawingShown: BrickFields | undefined;
  // The live strokes and the line under way: their strips (pens, highlighters), their meshes, and
  // the Pencil's version they show
  private readonly liveStrips = [new StrokeStrip(), new StrokeStrip()] as const;
  private liveStrokes: Mesh<Geometry, Shader>[] = [];
  private liveStrokesPencil = -1;
  /** The line being drawn with the Pencil (docs/specs/pencil.md). */
  readonly pencil = new Pencil();
  readonly editor: BoardEditor;
  /** The page's own changes, in steps (docs/specs/undo-redo.md): the selection's and the
   * engine's go through it. */
  readonly history: History;
  /** The bricks selected and hovered, and the gesture under way (docs/specs/selection.md). */
  readonly selection: Selection;
  /** The brick being drawn with the Rectangle tool (docs/specs/interface-shell.md). */
  readonly creation = new Creation();
  /** The arrow or line being drawn with the A or L tool (docs/specs/arrows.md). */
  readonly arrowCreation: ArrowCreation;
  /** The copy a quick connect's drag would drop on the empty board, drawn as it will be
   * (docs/specs/quick-connect.md, Key functionality 4). */
  connectDrop: BrickFields | undefined;

  // The ghost of the copy a click on the handle under the pointer makes, and what it was found
  // for (the brick, its side, the bricks' edits): found again only when one of them changes
  private connectGhost: BrickFields | undefined;
  private ghostKey: string | undefined;
  private ghostSide = -1;
  private ghostEdits = -1;
  // Every arrow's mesh (docs/specs/arrows.md), and the snapshot of the arrows asked for last
  private arrowsMesh: Mesh<Geometry, Shader> | undefined;
  // The arrows' labels the GPU draws (docs/specs/arrow-text.md)
  private arrowLabels: ArrowLabels | undefined;
  private arrowsRev = 0;
  private arrowsSelection = -1;
  /** Whether the last poll of the description failed: the API does not answer. */
  pollFailing = false;
  // The chunks this front could not read, by key, at their revision; the arrows' snapshot
  // revision it could not read (0: none). Neither is asked for again until the board gives it
  // a new revision.
  private readonly unreadableChunks = new Map<string, number>();
  private unreadableArrows = 0;
  /** When the description was last read (performance.now()), undefined before. */
  lastSyncAt: number | undefined;
  /** When the description held was asked for (performance.now()); 0 for the one opened with. */
  describedAt = 0;
  /** Whether a brick is a box that formulas read by its own text, given by the engine. */
  isRead: (brick: number) => boolean = () => false;
  /** Called when what the shell shows may have changed: the description, the saving's state. */
  onShell: () => void = () => undefined;
  /** Called once a frame is drawn, which happens only when something changed: what stands over the
   * board follows it (docs/specs/one-simple-app.md, C). Not for a picture taken aside. */
  onDrawn: () => void = () => undefined;
  /** Called when the selection changes (the inspector follows it). */
  onSelection: () => void = () => undefined;
  private readonly overlay: SelectionOverlay;
  // The field a brick's text is written in (docs/specs/text-editing.md), once the canvas is in
  // the page; the font that measures the texts, once loaded
  private readonly saver: Saver;
  private textEditor: TextEditor | undefined;
  private gone = false;
  /** What "@" lists in a text, given by the engine as it starts. */
  linkPages: LinkPages | undefined;
  /** The blocks that calculate (docs/specs/formulas.md), given by the engine. */
  blocks: BlockDesk | undefined;

  // The texts the browser draws while they can be read, and a count of the chunks' changes
  private htmlTexts: HtmlTexts | undefined;
  // While a snapshot is drawn the GPU draws the texts, which the browser's are not part of
  private gpuTexts = false;
  // While a picture is taken aside (picture): neither the dots, the selection nor onDrawn, and
  // whether all it shows was there
  private aside = false;
  private settled = false;
  private chunksVersion = 0;
  // The dots under the board (docs/specs/interface-shell.md), made once PixiJS is initialised
  private grid: BoardGrid | undefined;
  private brickFont: BrickFont | undefined;
  // Whether every face of the font was asked for, once the texts in view had asked for theirs
  private facesAsked = false;
  // The description's poll: its timer, and whether a request is out
  private syncTimer: number | undefined;
  private syncing = false;
  private asking = Promise.resolve();
  /** Called once chunks held were baked again, by another page or an agent: their bricks may have
   * moved under the pointer. */
  onBaked: () => void = () => undefined;
  private previewRev: number;
  // The preview tiles, cut from the atlas once it arrives; whether it came, or failed
  private readonly tiles = new Map<string, Sprite>();
  private previewSettled = false;
  private fontAsked = false;
  // The font's loading, once asked: what whenMeasure waits for
  private fontLoad: Promise<BrickFont | undefined> | undefined;
  // The marks already left
  private previewMarked = false;
  private squaresMarked = false;
  // Whether the first arrows' snapshot is in the store, and whether a frame was marked with it
  private arrowsLoaded = false;
  private arrowsMarked = false;

  private constructor(
    private readonly gl: WebGLRenderer,
    private readonly host: HTMLElement,
    private board: BoardDescription,
    private readonly onResize: (viewport: Viewport) => void,
  ) {
    this.kit = createBricksKit();
    this.styled = new StyledLayer(this.kit);
    this.strokesKit = createStrokesKit();
    this.pencil.onChange = () => {
      this.requestFrame();
    };
    this.loader = createChunkLoader(withPlots);
    this.pending = [...board.chunks];
    this.previewRev = board.preview.rev;
    this.live = new LiveLayer();
    this.saver = new Saver(() => this.board.version);
    this.editor = new BoardEditor(this.live, (changes, parts, links, arrows) =>
      this.saver.send(changes, parts, links, arrows).then(
        (answer) => {
          // A box read by a formula: what it gives is asked for now, not at the next tick
          if (changes.some((change) => 'id' in change && this.isRead(change.id))) {
            window.setTimeout(() => void this.syncBoard(), 0);
          }

          return answer;
        },
        (error: unknown) => {
          // The board was seeded again: the page starts over with the new one
          if (error instanceof ChangesRefused && error.status === 409) {
            this.editor.stop();
            window.location.reload();
          }

          throw error;
        },
      ),
    );
    this.images = new BoardImages(() => {
      this.requestFrame();
    }, this.editor.imageAverages);
    this.icons = new BoardIcons(() => {
      this.requestFrame();
    });
    this.portals = new BoardPortals(
      () => gl.resolution,
      (region) => this.looks.get(region)?.background,
      (region) => this.cardPages.get(region),
      () => {
        this.requestFrame();
      },
    );
    this.stopCounting = boardVariables.subscribe(() => {
      this.countPages();
    });
    this.uploads = new UploadsLayer(host, () => {
      this.requestFrame();
    });
    this.history = new History(this.editor);
    this.selection = new Selection(this.live, this.history);
    this.selection.measure = () => this.measure;
    this.editor.measure = () => this.measure;
    this.selection.onChange = () => {
      // A text opened takes the keyboard at once, not at the next frame: the keys typed between
      // would go to the board
      this.textEditor?.update(this.view, this.viewport);
      this.requestFrame();
      this.onSelection();
    };
    // At the renderer's resolution, the device's ratio (gl.init below)
    this.overlay = new SelectionOverlay(() => {
      this.requestFrame();
    }, window.devicePixelRatio);
    this.creation.onChange = () => {
      this.requestFrame();
    };
    this.arrowCreation = new ArrowCreation(this.editor.arrows, this.bricksNear);
    // An end of an arrow selected, dragged, dropped as the A tool's end is (its anchors shown)
    this.selection.arrowEnds = this.arrowCreation;
    this.arrowCreation.onChange = () => {
      this.requestFrame();
    };
    this.editor.onChange = () => {
      // A brick deleted, here or by another page, leaves the selection
      this.selection.prune();
      this.requestFrame();
      this.onShell();
    };
    this.editor.onSaveState = () => {
      this.onShell();
    };
    this.editor.sync(board);
    // The view the engine will set first: the whole board in the host, at 100 % at most
    this.view = openingView(boundsOf(board), this.viewport);
    this.stats = {
      mode: 'tiles',
      drawnSquares: 0,
      totalSquares: board.count,
      drawnTexts: 0,
      textsMode: 'gpu',
      htmlTexts: 0,
      loadedChunks: 0,
      totalChunks: board.chunks.length,
      loadedObjects: 0,
      drawnTiles: 0,
      drawCalls: 0,
      gpuBytes: 0,
      imageBytes: 0,
      imagesTextured: 0,
      iconsDrawn: 0,
      iconCells: 0,
      liveBricks: 0,
      pendingChanges: 0,
      tileBytes: 0,
      waitingChunks: board.chunks.length,
      gridAlpha: 0,
      drawMs: 0,
      drawAt: 0,
      previewAt: undefined,
      squaresAt: undefined,
      frames: 0,
      asleep: false,
    };
    this.askPreview();
    this.askChunks();
    this.askArrows();
  }

  /**
   * create
   *
   * Args:
   *   - host:     the element the canvas fills
   *   - board:    the board's description
   *   - onResize: called with the new viewport when the host changes size
   *
   * Returns: the renderer, its canvas in `host`, its loads under way, nothing drawn until setView
   */
  static async create(
    host: HTMLElement,
    board: BoardDescription,
    onResize: (viewport: Viewport) => void,
  ): Promise<BoardRenderer> {
    const gl = new WebGLRenderer();
    const renderer = new BoardRenderer(gl, host, board, onResize);

    try {
      await gl.init({
        // Only the extensions imported with pixi.js: none fetched on demand
        skipExtensionImports: true,
        background: BOARD_BACKGROUND,
        width: host.clientWidth,
        height: host.clientHeight,
        resolution: window.devicePixelRatio,
        autoDensity: true,
        antialias: false,
        powerPreference: 'high-performance',
      });

      // PixiJS falls back on WebGL 1 when WebGL 2 is missing: refused here, as the page has no
      // probe of its own
      if (gl.context.webGLVersion !== 2) {
        gl.destroy();
        throw new Error('This browser does not give a WebGL 2 context.');
      }
    } catch (error) {
      renderer.stopLoads();
      throw error;
    }

    renderer.start();

    return renderer;
  }

  /** The board's description, the last read. */
  get description(): BoardDescription {
    return this.board;
  }

  /** The field a brick's text is written in: the Lines row styles its lines (rich-text.md); undefined until its
   * code, fetched as the board starts, is there. */
  get textField(): TextEditor | undefined {
    return this.textEditor;
  }

  /** The font's widths, once every face is loaded: they size bricks, which are saved (a larger text
   * size grows its brick), so none is given while one could be a missing face's. */
  get measure(): Measure | undefined {
    return this.brickFont?.faces.complete === true ? this.brickFont.measure : undefined;
  }

  /** The canvas, for the controls to listen to. */
  get canvas(): HTMLCanvasElement {
    return this.gl.canvas;
  }

  /** The table of the frames that clip, fade and scroll (clips.ts): Play scrolls through it
   * (docs/specs/variables-and-prefabs.md, item 37). */
  get clips(): ClipTable {
    return this.live.clips;
  }

  /** The bricks as the hit tests read them: Play meets its links through them. */
  get hitSource(): HitSource {
    return this.live;
  }

  /** A number that changes with what the board holds: its edits and its chunks. */
  get revision(): number {
    return this.live.edits + this.chunksVersion;
  }

  /** The chunks put on the GPU so far. */
  get chunksRevision(): number {
    return this.chunksVersion;
  }

  /** The colour behind the board now, 0xRRGGBB. */
  get ground(): number {
    return this.background;
  }

  /**
   * picture
   *
   * Args:    box: a part of the plane, on any page; width: the picture's, in its own pixels; around:
   *          what is set before it is drawn and put back after, for a Play's scrolls and variants
   * Returns: that part drawn aside, as the board draws it but without the dots nor the selection, its
   *          texts by the GPU, and whether all it shows was there: a picture, an icon, a font or the
   *          bricks may still be loading, and it is to be asked for again; undefined before the board
   *          is shown
   * Purpose: what a Play shows in a frame and what is downloaded (docs/specs/one-simple-app.md, C). The
   *          board's own canvas is lent for it, a part of PICTURE_SIDE at a time so that any size is
   *          exact, then the frame shown is drawn again in the same task: nobody sees it
   */
  picture(
    box: Rect,
    width: number,
    around: (draw: () => void) => void = (draw) => {
      draw();
    },
  ): { canvas: HTMLCanvasElement; settled: boolean } | undefined {
    if (!this.ready || this.asleep) {
      return undefined;
    }

    const { view } = this;
    const { width: screenWidth, height: screenHeight } = this.viewport;
    const ratio = this.gl.resolution;
    const scale = width / (box.maxX - box.minX);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(1, Math.round((box.maxY - box.minY) * scale));
    const context = canvas.getContext('2d');
    // The canvas lent as it is when the picture fits in it: a size changed is a buffer made again
    const fits =
      ratio === 1 && canvas.width <= screenWidth && canvas.height <= Math.floor(screenHeight);
    const across = fits ? screenWidth : Math.min(PICTURE_SIDE, canvas.width);
    const down = fits ? screenHeight : Math.min(PICTURE_SIDE, canvas.height);
    // Set in the function below, which the type checker does not follow
    let settled = true as boolean;
    this.aside = true;
    this.gpuTexts = true;

    try {
      if (!fits) {
        this.gl.resize(across, down, 1);
      }

      around(() => {
        for (let y = 0; y < canvas.height; y += down) {
          for (let x = 0; x < canvas.width; x += across) {
            this.view = {
              centerX: box.minX + (x + across / 2) / scale,
              centerY: box.minY + (y + down / 2) / scale,
              scale,
            };
            this.draw();
            settled &&= this.settled;
            context?.drawImage(this.gl.canvas, x, y);
          }
        }
      });
    } finally {
      this.gpuTexts = false;

      if (!fits) {
        this.gl.resize(screenWidth, screenHeight, ratio);
      }

      this.view = view;
      this.draw();
      this.aside = false;
    }

    return { canvas, settled: settled && this.loadedWithin(box) };
  }

  // Whether all that the frame just drawn shows was there to be drawn
  private allThere(more: boolean): boolean {
    return (
      !more &&
      this.arrived.length === 0 &&
      !this.images.busy &&
      !this.icons.busy &&
      (!this.fontAsked || this.brickFont?.faces.complete === true) &&
      (!this.effectsAsked || this.effects !== undefined) &&
      (!this.backdropAsked || this.backdrop?.ready === true)
    );
  }

  /**
   * pixelAt
   *
   * Args:    point: a point of the board, in CSS pixels from its top-left corner; text: whether
   *          what is there has a text, which the canvas lacks while the browser draws the texts
   * Returns: the colour drawn there, 0xRRGGBBFF, the board's own background where nothing is;
   *          undefined before the first frame or outside the canvas
   * Purpose: the pipette (docs/specs/variables-and-prefabs.md, item 8): the stage drawn and read in
   *          the same task, as the drawing buffer is not kept. Over a text the browser draws, the
   *          GPU draws it for the read, then the frame without it, the one shown
   */
  pixelAt(point: Point, text: boolean): number | undefined {
    const viewport = this.viewport;

    if (
      !this.ready ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= viewport.width ||
      point.y >= viewport.height
    ) {
      return undefined;
    }

    const lettered = text && this.htmlTexts?.mode === 'html';

    if (lettered) {
      this.gpuTexts = true;

      try {
        this.draw();
      } finally {
        this.gpuTexts = false;
      }
    } else {
      this.renderStage(viewport);
    }

    const context = this.gl.gl;
    const ratio = this.gl.resolution;
    const x = Math.floor(point.x * ratio);
    const y = context.drawingBufferHeight - 1 - Math.floor(point.y * ratio);
    const read = new Uint8Array(4);
    context.readPixels(x, y, 1, 1, context.RGBA, context.UNSIGNED_BYTE, read);
    const [r = 0, g = 0, b = 0, a = 0] = read;

    if (lettered) {
      this.draw();
    }

    if (a === 0) {
      return ((this.background << 8) | 0xff) >>> 0;
    }

    // Undo the premultiplied alpha, the colour seen over the board's background
    const over = (channel: number, shift: number): number =>
      Math.round(channel + ((this.background >>> shift) & 0xff) * (1 - a / 255));
    return ((over(r, 16) << 24) | (over(g, 8) << 16) | (over(b, 0) << 8) | 0xff) >>> 0;
  }

  /** The size of the drawing surface, in CSS pixels. */
  get viewport(): Viewport {
    return this.ready
      ? { width: this.gl.screen.width, height: this.gl.screen.height }
      : { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  /**
   * setView
   *
   * Args:    view: what to show
   * Returns: nothing; the frame is drawn at the next animation frame, once however many views
   * were set before it
   */
  setView(view: View): void {
    this.view = view;
    this.requestFrame();
  }

  /** Whether something is not saved that the page's last request may not save either (leaving.ts). */
  asksToStay(blocks: readonly LeavingBlock[]): boolean {
    return this.saver.asks(this.editor.leaving(), this.editor.retrying, blocks);
  }

  /**
   * leave
   *
   * Args:    blocks: the formulas not sent yet
   * Purpose: the page goes: it is sent in one last request, and nothing after it (leaving.ts)
   */
  leave(blocks: readonly LeavingBlock[] = []): void {
    const leaving = this.editor.leaving();
    this.editor.stop();
    this.saver.leave(leaving, blocks);
  }

  /**
   * destroy
   *
   * Purpose: stops the loads and the worker, removes the canvas, frees the GPU's resources
   */
  destroy(): void {
    this.gone = true;
    this.stopCounting();
    this.textEditor?.destroy();
    this.htmlTexts?.destroy();
    this.stopLoads();
    this.leave();
    window.clearInterval(this.syncTimer);
    this.observer?.disconnect();
    this.stopDensity?.();

    this.frames.stop();
    this.images.destroy();
    this.icons.destroy();
    this.plots?.destroy();
    this.tables?.destroy();
    this.surfaces?.destroy();
    this.backdrop?.destroy();
    this.uploads.destroy();
    this.stage.destroy({ children: true, texture: true, textureSource: true });
    this.portals.destroy();
    window.clearTimeout(this.programsTimer);
    boardPrograms.detach();
    this.gl.destroy({ removeView: true });
  }

  /** The tables drawn with the board from now on, with the plots, over the bricks. */
  drawTables(tables: BoardDatabase): void {
    if (this.abort.signal.aborted) {
      tables.destroy();
      return;
    }

    this.tables = tables;
    this.plotLayer.addChild(tables.layer);
    this.overlay.ringOf = tables.view.ringOf;
    tables.view.attach({
      canvas: this.gl.canvas,
      selection: this.selection,
      view: () => this.view,
      viewport: () => this.viewport,
      upload: (source) => {
        this.gl.texture.initSource(source);
      },
    });
    boardPrograms.prepare(tables.view.programs);
    this.requestFrame();
  }

  // PixiJS initialised: the canvas in the host, its size followed, the first frame asked for
  private start(): void {
    this.warmShaders();
    boardPrograms.attach(
      this.gl.gl,
      () => {
        this.requestFrame();
      },
      (glProgram) => {
        // Not bound: what is bound goes with a draw
        this.gl.shader._getProgramData(glProgram);
      },
    );
    // Made once the board is open, so that a brick given its first style does not leave the screen while they
    // are, nor a page opened wait for the first of its pictures or its icons
    this.programsTimer = window.setTimeout(() => {
      boardPrograms.opened();
      boardPrograms.prepare([
        styledProgram(true),
        styledProgram(false),
        pictureFillProgram(true),
        pictureFillProgram(false),
        ...this.images.programs,
        ...[this.grid?.mesh, this.icons.layer, this.overlay.layer].flatMap(programsIn),
      ]);
    }, WARM_PROGRAMS_MS);
    this.host.appendChild(this.gl.canvas);
    this.squareLayer.sortableChildren = true;
    // What hides what is under it of the styled bricks, before every brick (board-styled.ts)
    this.styled.solid.zIndex = -1;
    this.squareLayer.addChild(this.styled.solid);
    this.liveMesh = createLiveMesh(this.kit, this.live.instances, 0);
    this.liveMesh.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(this.liveMesh);
    this.drawingMesh = createLiveMesh(this.kit, this.drawingInstance, 0);
    this.drawingMesh.zIndex = Number.MAX_SAFE_INTEGER;
    this.drawingMesh.renderable = false;
    this.squareLayer.addChild(this.drawingMesh);
    // The pictures after every brick, so one seen through shows the bricks under it
    this.images.layer.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(this.images.layer);
    this.styled.clear.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(this.styled.clear);
    this.icons.layer.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(this.icons.layer);
    this.plotLayer.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(this.plotLayer);
    void plotCode.arrived.then(() => {
      const code = plotCode.now;

      if (code && !this.abort.signal.aborted) {
        this.plots = new code.BoardPlots();
        this.plotLayer.addChild(this.plots.layer);
        boardPrograms.prepare(this.plots.programs);
        this.requestFrame();
      }
    });
    void surfaceCode.arrived.then(() => {
      const code = surfaceCode.now;

      if (code && !this.abort.signal.aborted) {
        this.surfaces = new code.BoardSurfaces(this.gl, () => {
          this.requestFrame();
        });
        this.plotLayer.addChild(this.surfaces.layer);
        boardPrograms.prepare(this.surfaces.programs);
        this.prepareSurfaces();
        this.requestFrame();
      }
    });
    // The softened bodies and the inner shadows over those, then the shadows after every box,
    // picture and icon: each falls on those under its brick
    const { bodies, shadows } = this.effectLayers;
    bodies.zIndex = Number.MAX_SAFE_INTEGER;
    shadows.zIndex = Number.MAX_SAFE_INTEGER;
    this.squareLayer.addChild(bodies, shadows);
    // The live strokes after the live bricks, the pens' then the highlighters'
    this.liveStrokes = [false, true].map((highlighter) => {
      const mesh = createStrokeMesh(this.strokesKit, new Float32Array(0), highlighter, true);
      mesh.zIndex = Number.MAX_SAFE_INTEGER;
      mesh.renderable = false;
      this.squareLayer.addChild(mesh);
      return mesh;
    });
    this.grid = new BoardGrid(this.gl.resolution);
    this.stage.addChild(
      this.grid.mesh,
      this.tileLayer,
      this.squareLayer,
      this.portals.layer,
      this.texts.layer,
      (this.arrowsMesh = createArrowsMesh(this.editor.arrows.instances, 0)),
      (this.arrowLabels = new ArrowLabels(createGlyphsKit())).layer,
    );
    this.stage.addChild(this.overlay.layer);

    // Over the canvas, under the text field and the cards
    this.htmlTexts = new HtmlTexts(this.host, this.gl.canvas.nextSibling);
    // Outside the first script: a text opened before it came has its field as soon as it does
    const { canvas } = this.gl;
    void untilLoaded(
      () => import('./text-editor.js'),
      () => {
        // Nowhere to write: the text is closed, and the board has its keys
        this.selection.close();
      },
    ).then((code) => {
      if (this.gone) {
        return;
      }

      const field = new code.TextEditor(
        this.host,
        canvas,
        this.selection,
        this.editor,
        this.editor.arrows,
        () => this.measure,
        () => this.blocks,
      );
      field.links.pages = this.linkPages;
      // The Lines row follows the caret in the text written (docs/specs/rich-text.md, item 5)
      field.onCaret = () => {
        this.onSelection();
      };
      this.textEditor = field;
      this.requestFrame();
    });
    // The depth test passes when nearer or equal: each brick over those before it, each text over
    // its own brick (depth.ts); PixiJS never sets the function itself
    const context = this.gl.gl;
    context.depthFunc(context.LEQUAL);
    this.observer = new ResizeObserver(() => {
      this.resize();
    });
    this.observer.observe(this.host);
    this.followDensity();
    this.ready = true;
    this.syncTimer = window.setInterval(() => {
      void this.syncBoard();
    }, SYNC_EVERY_MS);
    this.requestFrame();
  }

  /**
   * syncNow
   *
   * Purpose: the description asked for at once, for what this page asked the server to change (the sizes of
   *          the tables at another level, docs/specs/database-diagram.md): it would else show at the next
   *          poll, up to SYNC_EVERY_MS later. One asked for before the change may miss it: asked after it
   */
  async syncNow(): Promise<void> {
    await this.asking;
    await this.syncBoard();
  }

  // The description asked again, when the page is visible and saves nothing (a description read
  // while a batch is in flight could miss it); applied when it changed
  private syncBoard(): Promise<void> {
    if (this.syncing || document.hidden || this.editor.busy) {
      return Promise.resolve();
    }

    this.asking = this.askBoard();
    return this.asking;
  }

  private async askBoard(): Promise<void> {
    this.syncing = true;
    const asked = performance.now();

    try {
      const board = await fetchDescriptionSince(this.board, this.abort.signal);
      this.setPollFailing(false);
      this.lastSyncAt = performance.now();

      if (board && !this.abort.signal.aborted) {
        this.describedAt = asked;
        this.applyBoard(board);
      } else if (board === undefined && !this.abort.signal.aborted) {
        // Nothing changed: the description the page has is the board's as of now. What waited for
        // one is done with it: the arrows and the chunks that failed to load, a list set aside for a change under way
        this.describedAt = asked;
        this.askArrows();
        this.askRefused();
        this.onShell();
      }
    } catch {
      // Asked again at the next tick
      this.setPollFailing(!this.abort.signal.aborted);
    } finally {
      this.syncing = false;
    }
  }

  /** Whether part of the board (a chunk, the arrows) came in a form this front cannot read. */
  get unreadable(): boolean {
    return this.unreadableChunks.size > 0 || this.unreadableArrows > 0;
  }

  // An unreadable part noted or cleared, the shell told when that changes what it shows
  private noteUnreadable(change: () => void): void {
    const was = this.unreadable;
    change();

    if (this.unreadable !== was) {
      this.onShell();
    }
  }

  private setPollFailing(failing: boolean): void {
    if (failing !== this.pollFailing) {
      this.pollFailing = failing;
      this.onShell();
    }
  }

  // A new description: the chunks baked again asked for (swapped once they arrive), those
  // emptied gone, the new preview asked for, the other pages' changes drawn
  private applyBoard(board: BoardDescription): void {
    if (board.version !== this.board.version) {
      // What is not saved yet was made on a board that is no more
      this.editor.stop();
      window.location.reload();
      return;
    }

    this.board = board;
    this.stats.totalSquares = board.count;
    this.stats.totalChunks = board.chunks.length;
    const listed = new Map(board.chunks.map((chunk) => [chunkKey(chunk.cx, chunk.cy), chunk]));
    // An unreadable chunk baked again, or gone, may be asked for (or forgotten) once more
    this.noteUnreadable(() => {
      for (const [key, rev] of this.unreadableChunks) {
        if (listed.get(key)?.rev !== rev) {
          this.unreadableChunks.delete(key);
        }
      }
    });

    for (const key of [...this.meshes.keys()]) {
      if (!listed.has(key)) {
        this.dropChunk(key);
      }
    }

    this.pending = [
      ...this.pending.flatMap((chunk) => {
        const now = listed.get(chunkKey(chunk.cx, chunk.cy));
        return now ? [now] : [];
      }),
      ...board.chunks.filter((chunk) => {
        const key = chunkKey(chunk.cx, chunk.cy);
        const rev = this.loadedRevs.get(key);
        // Not one already loading or arrived at this revision: while asleep none reaches the GPU,
        // and each poll would ask for it again
        return (
          rev !== undefined &&
          rev !== chunk.rev &&
          !this.isPending(chunk) &&
          !this.isLoadingNow(chunk)
        );
      }),
      // A chunk new to the page, unless it could not be read at this revision; one that arrived at
      // an older revision while asleep is asked for again, so the wake draws it as it is now
      ...board.chunks.filter(
        (chunk) =>
          !this.loadedRevs.has(chunkKey(chunk.cx, chunk.cy)) &&
          !this.unreadableChunks.has(chunkKey(chunk.cx, chunk.cy)) &&
          !this.isPending(chunk) &&
          !this.isLoadingNow(chunk),
      ),
    ];
    // Those refused are among them, at the revision they have now
    this.refused = [];
    this.chunksVersion += 1;

    if (board.preview.rev !== this.previewRev) {
      this.previewRev = board.preview.rev;
      this.askPreview();
    }

    this.editor.sync(board);
    this.askArrows();
    this.settle();
    this.requestFrame();
    this.loadAsleep();
    this.onShell();
  }

  // The chunks that failed asked for once more, the board being read again and as it was
  private askRefused(): void {
    if (this.refused.length > 0) {
      this.pending.push(
        ...this.refused.filter(
          (chunk) =>
            !this.isPending(chunk) &&
            !this.isLoadingNow(chunk) &&
            this.loadedRevs.get(chunkKey(chunk.cx, chunk.cy)) !== chunk.rev,
        ),
      );
      this.refused = [];
      this.requestFrame();
      this.loadAsleep();
    }
  }

  // While asleep, the chunks baked again in view loaded (by the worker, not the GPU), as the
  // frames would ask for them: at the wake they are uploaded at once
  private loadAsleep(): void {
    if (this.frames.asleep && this.ready) {
      this.askChunks();
    }
  }

  // The arrows' snapshot the description names asked for, when newer than the one asked last;
  // asked again at the next description when it cannot be read
  private askArrows(): void {
    const { rev } = this.board.arrows;

    if (rev <= this.arrowsRev) {
      // A board without a snapshot has its arrows (live ones, if any) from the description
      this.arrowsLoaded ||= rev === 0;
      return;
    }

    this.arrowsRev = rev;
    void fetchArrows(this.board.version, rev, this.abort.signal).then(
      (snapshot) => {
        // A snapshot that decodes but cannot be loaded is as unreadable as one that does not
        try {
          this.editor.loadArrows(snapshot, rev);
        } catch {
          this.noteUnreadable(() => (this.unreadableArrows = rev));
          return;
        }

        this.noteUnreadable(() => (this.unreadableArrows = 0));
        this.arrowsLoaded = true;
        this.requestFrame();
      },
      (error: unknown) => {
        // Unreadable: kept as asked for, so only a new revision asks again; otherwise asked again
        // with the next description
        if (error instanceof RangeError) {
          this.noteUnreadable(() => (this.unreadableArrows = rev));
        } else if (this.arrowsRev === rev) {
          this.arrowsRev = 0;
        }
      },
    );
  }

  /**
   * quickPlaceOf
   *
   * Args:    key, box: a brick; side: the side of its quick-connect handle; out: written
   * Returns: `out`, where a click on that handle puts its copy (docs/specs/quick-connect.md, Key
   * functionality 3): the bricks the page holds around it read once, frames and itself left out
   */
  quickPlaceOf(key: string, box: ConnectBox, side: number, out: QuickPlace): QuickPlace {
    const obstacles: Rect[] = [];

    for (const met of bricksMeeting(this.live, searchArea(box, side))) {
      if (met.key !== key && met.shape !== SHAPE_FRAME) {
        obstacles.push({
          minX: met.x,
          minY: met.y,
          maxX: met.x + met.width,
          maxY: met.y + met.height,
        });
      }
    }

    return quickPlace(box, side, obstacles, out);
  }

  // The ghost of the copy a click on the quick-connect handle under the pointer would make
  private ghostOf(): BrickFields | undefined {
    const selection = this.selection;
    const key = selection.connecting;
    const side = selection.connectSide;

    if (key === undefined || side < 0 || selection.busy) {
      this.ghostKey = undefined;
      this.connectGhost = undefined;
      return undefined;
    }

    const edits = this.editor.edits;

    if (key !== this.ghostKey || side !== this.ghostSide || edits !== this.ghostEdits) {
      this.ghostKey = key;
      this.ghostSide = side;
      this.ghostEdits = edits;
      const fields = this.editor.fieldsOf(key);
      const place = fields
        ? this.quickPlaceOf(key, fields, side, { x: 0, y: 0, side: 0 })
        : undefined;
      this.connectGhost = fields && place ? { ...fields, x: place.x, y: place.y } : undefined;
    }

    return this.connectGhost;
  }

  // The brick under a board point, or the one nearest within `reach` (the A and L tools); never a
  // stroke, which arrows do not anchor to (docs/specs/pencil.md)
  /** The brick under a board point, or the nearest within reach (the arrows' tools'). */
  readonly bricksNear: BricksNear = (x, y, reach, except) => {
    const top = brickAt(this.live, x, y);

    if (top && top.key !== except && top.shape !== SHAPE_STROKE) {
      return { key: top.key, box: top };
    }

    if (reach <= 0) {
      return undefined;
    }

    let found: ReturnType<BricksNear>;
    let nearest = reach;

    for (const met of bricksMeeting(
      this.live,
      { minX: x - reach, minY: y - reach, maxX: x + reach, maxY: y + reach },
      200,
    )) {
      if (met.key === except || met.shape === SHAPE_STROKE) {
        continue;
      }

      // The distance in the brick's own frame, for a turned one (docs/specs/rotation.md)
      const at = unturned(x, y, met);
      const dx = Math.max(met.x - at.x, 0, at.x - met.x - met.width);
      const dy = Math.max(met.y - at.y, 0, at.y - met.y - met.height);
      // A frame is met by its border, not its inside, as a press meets it: an end dropped on the
      // empty ground of a frame stays free, or goes on an arrow there (docs/specs/free-anchors.md)
      const distance =
        met.shape === SHAPE_FRAME && dx === 0 && dy === 0
          ? Math.min(
              at.x - met.x,
              met.x + met.width - at.x,
              at.y - met.y,
              met.y + met.height - at.y,
            )
          : Math.hypot(dx, dy);

      if (distance <= nearest) {
        nearest = distance;
        found = { key: met.key, box: met };
      }
    }

    return found;
  };

  // Whether a chunk is waiting to be asked for
  private isPending(chunk: ChunkPlace): boolean {
    return this.pending.some((other) => other.cx === chunk.cx && other.cy === chunk.cy);
  }

  // Whether a chunk is loading, or arrived, at the revision the board gives it
  private isLoadingNow(chunk: BoardDescription['chunks'][number]): boolean {
    return this.loading.get(chunkKey(chunk.cx, chunk.cy)) === chunk.rev;
  }

  // A chunk uploaded, dropped or failed at a revision: a newer one may still be loading
  private loadingOver(key: string, rev: number): void {
    if (this.loading.get(key) === rev) {
      this.loading.delete(key);
    }
  }

  // A chunk gone from the GPU: its mesh, its texts, the live bricks hidden in it
  private dropChunk(key: string): void {
    const chunk = this.meshes.get(key);

    if (!chunk) {
      return;
    }

    this.meshes.delete(key);
    this.loaded.delete(key);
    this.loadedRevs.delete(key);
    this.texts.remove(key);
    this.chunksVersion += 1;
    this.live.removeChunk(key);
    destroyChunkMesh(this.kit, chunk.mesh);
    this.styled.drop(key);

    for (const strokes of chunk.strokes) {
      destroyStrokeMesh(strokes);
    }

    this.effects?.removeChunk(key);
    this.effectsWaiting.delete(key);

    this.stats.gpuBytes -= chunk.bytes;
    this.stats.loadedObjects -= chunk.count;
    this.stats.loadedChunks = this.loaded.size;
  }

  // The live bricks whose change is baked leave the live layer, once every chunk is on the GPU
  // at the revision the description gives it
  private settle(): void {
    // A gesture holds the bricks it moves by their keys, and a brick made here changes key as it
    // leaves the layer: they all stay in it until the gesture ends (the next frame drawn then)
    this.settleLater = this.selection.busy;

    if (this.settleLater) {
      return;
    }

    const swapped = this.board.chunks.every(
      (chunk) => this.loadedRevs.get(chunkKey(chunk.cx, chunk.cy)) === chunk.rev,
    );
    this.editor.settle(this.board.baked, swapped);
  }

  // Compiles the two shaders the board draws with, a sprite's and the bricks', by drawing
  // nothing with each: a frame off the screen, while the atlas and the chunks are still on their
  // way, rather than at the first frame that shows them (as a game warms its shaders on loading)
  private warmShaders(): void {
    const warm = new Container();
    const sprite = new Sprite(Texture.WHITE);
    // One brick of size 0: covering nothing, drawn transparent
    const mesh = createChunkMesh(this.kit, new ArrayBuffer(INSTANCE_BYTES), new Uint32Array(1));
    // A strip of four vertices at one point, of no width: no area
    const strokes = createStrokeMesh(this.strokesKit, new Float32Array(STROKE_VERTEX_BYTES), false);
    sprite.position.set(-10, -10);
    warm.addChild(sprite, mesh, strokes);
    this.gl.render(warm);
    destroyChunkMesh(this.kit, mesh);
    strokes.geometry.getBuffer('aCentre').destroy();
    warm.destroy({ children: true });
  }

  // Loads Inter 400 and turns it into the distance-field font, at the first frame a text may be
  // read (none can at the opening's view, which keeps it off the opening's path); the texts show
  // once it is ready, the board drawn meanwhile, and those in another face once theirs is. A font
  // that fails leaves the bricks without their texts
  private askFont(): Promise<BrickFont | undefined> {
    this.fontAsked = true;
    this.fontLoad ??= installBrickFont().then(
      (font) => {
        if (!this.abort.signal.aborted) {
          this.brickFont = font;
          font.faces.onLoaded = () => {
            if (!this.abort.signal.aborted) {
              this.requestFrame();
            }
          };
          this.texts.setFont(font);
          this.arrowLabels?.setFont(font);
          this.editor.arrows.setMeasure(font.measure);
          this.requestFrame();
        }

        return font;
      },
      () => undefined,
    );
    return this.fontLoad;
  }

  /**
   * whenMeasure
   *
   * Returns: the font's widths once every face is loaded, asked now if no text asked for it yet (a
   *          table fitted to its columns at 100 %, where the browser draws the texts); undefined if a
   *          face fails
   */
  async whenMeasure(): Promise<Measure | undefined> {
    const font = await this.askFont();
    await font?.faces.askAll().catch(() => undefined);

    return this.measure;
  }

  private stopLoads(): void {
    this.abort.abort();
    this.loader.destroy();
  }

  /**
   * fadeIn
   *
   * Purpose: the card a page was entered through drawn over its contents and faded out in
   *          ENTER_FADE_MS, after a swap into it by the zoom (docs/specs/portal-zoom.md, item 5)
   */
  fadeIn(): void {
    this.fadeStart = performance.now();
    this.requestFrame();
  }

  /**
   * bricksIn
   *
   * Args:    rect: a rectangle of the plane
   * Returns: the bricks the page holds wholly within it, locked ones left out
   */
  bricksIn(rect: Rect): Hit[] {
    return bricksWithin(this.live, rect);
  }

  /**
   * loadedWithin
   *
   * Args:    rect: a rectangle of the plane
   * Returns: whether every chunk of the board meeting it is loaded at its current revision
   */
  loadedWithin(rect: Rect): boolean {
    const minCx = Math.floor(rect.minX / CHUNK_SIZE);
    const maxCx = Math.floor(rect.maxX / CHUNK_SIZE);
    const minCy = Math.floor(rect.minY / CHUNK_SIZE);
    const maxCy = Math.floor(rect.maxY / CHUNK_SIZE);

    return this.board.chunks.every(
      (chunk) =>
        chunk.cx < minCx ||
        chunk.cx > maxCx ||
        chunk.cy < minCy ||
        chunk.cy > maxCy ||
        this.loadedRevs.get(chunkKey(chunk.cx, chunk.cy)) === chunk.rev,
    );
  }

  // One frame at the next animation frame, whatever the number of changes before it; none before
  // PixiJS is ready (what arrives waits, start() asks for the first frame)
  requestFrame(): void {
    if (!this.ready) {
      return;
    }

    this.frames.request();
  }

  /**
   * sleep
   *
   * Purpose: the board out of sight under a variables page (docs/specs/variables-pages.md, "No
   * engine on this page"): no frame drawn, nothing sent to the GPU. The poll goes on, and with it
   * the live layer and the chunks baked again, loaded but not uploaded, so that the board is right
   * at the wake
   */
  sleep(): void {
    this.frames.sleep();
    this.stats.asleep = true;
  }

  /**
   * wake
   *
   * Purpose: the board shown again: one frame at once, which uploads every chunk arrived while
   * asleep, so that what changed meanwhile is drawn at the first frame
   */
  wake(): void {
    this.stats.asleep = false;

    if (this.frames.wake()) {
      this.uploadAll = true;
    }
  }

  /** Whether the engine sleeps under a variables page. */
  get asleep(): boolean {
    return this.frames.asleep;
  }

  // Uploads the arrived chunks the budget allows, draws each pass the insides ask for (the view's
  // own alone when it shows no compact frame), asks for more chunks, draws the overlay
  private draw(): void {
    probe.lap?.(DRAW);
    const start = performance.now();
    const viewport = this.viewport;

    // The bricks a graph layout moved, a step further on their glide (docs/specs/auto-layout.md)
    if (this.editor.glideTo(start)) {
      this.requestFrame();
    }

    // A gesture over: the bricks it kept in the live layer may leave it
    if (this.settleLater && !this.selection.busy) {
      this.settle();
    }

    probe.lap?.(LAYOUT);
    this.uploadArrived();
    this.uploadAll = false;
    probe.lap?.(UPLOADS);
    // The text being written is the field's, not drawn
    this.live.edited = this.selection.editing;
    this.refreshInsides();
    // What a drag moves is seen whole, out of the frames it came from
    this.live.hold(this.selection.carried);
    const main = this.view;
    this.overlay.update(
      this.selection,
      this.editor,
      main,
      viewport,
      this.creation.drawing ?? this.connectDrop,
      this.arrowCreation.target,
      this.ghostOf(),
      this.arrowCreation.host,
    );
    this.selection.drawnVersion = this.selection.version;
    this.textEditor?.update(main, viewport);
    this.brickFont?.pages.nextFrame();
    this.brickFont?.pages.makeRoom();
    const drawn = this.placePass(viewport);
    // The glyphs the pass asked for, sent at once (docs/specs/typography.md)
    this.brickFont?.atlas.flush();
    probe.lap?.(TEXTS);

    // The texts in view have asked for their faces: the others after them
    if (this.brickFont && !this.facesAsked) {
      this.facesAsked = true;
      this.brickFont.faces.askAll().catch(() => undefined);
    }

    const more = drawn.more;
    const drawCalls = drawn.calls;
    this.styled.holdBack();
    this.effects?.holdBack();

    if (this.gpuTexts && this.aside && this.grid) {
      this.settled = this.allThere(more);
      this.grid.mesh.renderable = false;
      this.overlay.layer.renderable = false;
      this.renderStage(viewport);
      this.grid.mesh.renderable = true;
      this.overlay.layer.renderable = true;
    } else {
      this.renderStage(viewport);
    }

    this.stats.drawCalls = drawCalls;
    this.stats.liveBricks = this.editor.live;
    this.stats.pendingChanges = this.editor.pending;
    this.stats.gridAlpha = this.grid?.alpha ?? 0;
    this.askChunks();
    this.stats.waitingChunks =
      this.pending.length + this.refused.length + this.inFlight + this.arrived.length;

    this.markProgress();
    this.stats.drawAt = performance.now();
    this.stats.drawMs = this.stats.drawAt - start;
    this.stats.frames = this.frames.drawn;
    probe.lap?.(END);

    // Arrows left to route (a chunk arrived after this frame's routing, or around the bricks
    // beyond this frame's budget) drawn at the next one
    if (this.arrived.length > 0 || more || this.editor.arrows.working) {
      this.requestFrame();
    }

    if (!this.aside) {
      this.onDrawn();
    }
  }

  // The stage drawn on the canvas, in parts when a box blurs what lies behind it
  // (docs/specs/inspector-looks.md, item 12)
  private renderStage(viewport: Viewport): void {
    const { backdrop, grid } = this;
    const glass = this.effects?.glass;

    if (this.blurred && backdrop && grid && glass) {
      this.pageParts ??= {
        stage: this.stage,
        ground: [grid.mesh, this.tileLayer],
        over: [this.portals.layer, this.overlay.layer],
      };
      backdrop.draw(this.pageParts, glass, this.view, viewport);
      return;
    }

    backdrop?.rest();
    this.gl.render({ container: this.stage, clear: true });
  }

  // A chunk's effects on the GPU, and the bytes they take there; those of a chunk read before what
  // draws them is here wait for it
  private addEffects(
    key: string,
    cx: number,
    cy: number,
    chunk: EffectsSource,
    frames: Float32Array | undefined,
    styles: ReadonlyMap<number, number> | undefined,
  ): number {
    if (this.effects) {
      return this.effects.addChunk(key, cx, cy, chunk, frames, styles);
    }

    if (
      chunk.extras?.shadow.some((shadow) => showsEffects(shadow, undefined)) === true ||
      chunk.parents?.style.some((style) => showsEffects(undefined, style)) === true
    ) {
      this.effectsWaiting.set(key, { cx, cy, chunk, frames, styles });
      this.askEffects();
    }

    return 0;
  }

  // What draws the shadows and the blurs, loaded at the first brick with one, out of the first
  // script; one that cannot be is asked for again at the next such brick
  private askEffects(): void {
    if (this.effectsAsked) {
      return;
    }

    this.effectsAsked = true;
    import('./board-effects.js').then(
      ({ BoardEffects }) => {
        if (this.abort.signal.aborted) {
          return;
        }

        this.effects = new BoardEffects(this.effectLayers, this.kit, (buffer) => {
          this.gl.buffer.updateBuffer(buffer);
        });

        for (const [key, { cx, cy, chunk, frames, styles }] of this.effectsWaiting) {
          const bytes = this.effects.addChunk(key, cx, cy, chunk, frames, styles);
          const held = this.meshes.get(key);
          this.stats.gpuBytes += bytes;

          if (held) {
            held.bytes += bytes;
          }
        }

        this.effectsWaiting.clear();
        this.live.dirty = true;
        this.requestFrame();
      },
      () => {
        this.effectsAsked = false;
      },
    );
  }

  // What blurs the boxes' backgrounds, loaded at the first one in view: until then, and for good
  // when it cannot be, they are drawn with their fills alone
  private askBackdrop(): void {
    this.backdropAsked = true;
    import('./board-backdrop.js').then(
      ({ BoardBackdrop }) => {
        if (!this.abort.signal.aborted) {
          this.backdrop = new BoardBackdrop(this.gl, this.kit);
          this.requestFrame();
        }
      },
      () => {
        this.backdropAsked = false;
      },
    );
  }

  // The level placed with this.view: the tiles and chunks its level of detail asks for, the live
  // bricks, pictures, icons, arrows, texts and the portals' thumbnails; an inside's chunks drawn at
  // any zoom, as an inside has no tiles. Returns whether more is to draw at the next frame, and
  // the draw calls
  private placePass(viewport: Viewport): { more: boolean; calls: number } {
    const rect = visibleRect(this.view, viewport);
    const level = spaceOf(this.view);
    const inside = level !== 0;
    this.tintBackground(level);
    // An inside's chunks are drawn at any zoom: it has no tiles
    const scale = inside ? Math.max(this.view.scale, SQUARES_MIN_SCALE) : this.view.scale;
    const work = frameWork(
      rect,
      scale,
      this.board.bounds,
      this.board.chunks,
      this.loaded,
      this.live.largeReaches,
    );

    for (const sprite of this.tiles.values()) {
      sprite.visible = false;
    }

    for (const { mesh, strokes } of this.meshes.values()) {
      mesh.visible = false;

      for (const stroke of strokes) {
        stroke.visible = false;
      }
    }

    this.styled.hide();
    this.effects?.hide();
    let drawnTiles = 0;

    for (const { cx, cy } of work.tiles) {
      const sprite = this.tiles.get(chunkKey(cx, cy));

      if (sprite) {
        this.place(sprite, cx, cy, viewport, CHUNK_SIZE / sprite.texture.width);
        drawnTiles += 1;
      }
    }

    let drawnSquares = 0;
    let strokeDraws = 0;
    let styledDraws = 0;
    let effectDraws = 0;

    for (const { cx, cy } of work.squares) {
      const key = chunkKey(cx, cy);
      const chunk = this.meshes.get(key);

      if (chunk) {
        this.place(chunk.mesh, cx, cy, viewport, 1);
        drawnSquares += chunk.count;

        for (const stroke of chunk.strokes) {
          this.place(stroke, cx, cy, viewport, 1);
          strokeDraws += 1;
        }

        for (const mesh of this.effects?.meshesOf(key) ?? []) {
          this.place(mesh, cx, cy, viewport, 1);
          effectDraws += 1;
        }

        styledDraws += this.styled.show(chunkKey(cx, cy), (mesh) => {
          this.place(mesh, cx, cy, viewport, 1);
        });
      }
    }

    // What the frames cut (docs/specs/layouts-without-limits.md, step 3), read by every program below
    boardClips.setView(this.view, viewport, this.gl.resolution);
    const gridShown =
      this.grid?.update(this.view, viewport, this.looks.get(level) ?? DEFAULT_LOOK) ?? false;
    probe.lap?.(REST);
    const liveShown = this.drawLive(viewport);
    styledDraws += this.styled.showLive((mesh) => {
      this.placeAt(mesh, this.live.origin.x, this.live.origin.y, viewport, 1);
    });
    effectDraws +=
      this.effects?.placeLive((mesh) => {
        this.placeAt(mesh, this.live.origin.x, this.live.origin.y, viewport, 1);
      }) ?? 0;
    const drawingShown = this.drawDrawing(viewport);
    const liveStrokesShown = this.drawLiveStrokes(viewport);
    probe.lap?.(UPLOADS);
    const detailed = scale >= SQUARES_MIN_SCALE;
    const squares = detailed ? work.squares : [];
    const imageDraws = this.images.update(
      squares,
      this.live,
      rect,
      this.view.scale,
      this.gl.resolution,
      { x: this.view.centerX, y: this.view.centerY },
    );
    this.placeAt(this.images.layer, this.live.origin.x, this.live.origin.y, viewport, 1);
    this.stats.imageBytes = this.images.textureBytes;
    this.stats.imagesTextured = this.images.texturedDrawn;
    const iconDraws = this.icons.update(
      squares,
      this.live,
      rect,
      this.view.scale,
      this.gl.resolution,
    );
    this.placeAt(this.icons.layer, this.live.origin.x, this.live.origin.y, viewport, 1);
    probe.lap?.(REST);
    const plotted = detailed ? squares : undefined;
    const plotDraws =
      (this.plots?.update(plotted, this.live, rect) ?? 0) +
      (this.surfaces?.update(plotted, this.live, rect, this.view.scale) ?? 0) +
      (this.tables?.update(plotted, rect, this.gl.resolution, this.background) ?? 0);
    this.placeAt(this.plotLayer, this.live.origin.x, this.live.origin.y, viewport, 1);
    probe.lap?.(PLOTS);
    this.stats.iconsDrawn = this.icons.drawn;
    this.stats.iconCells = this.icons.cells;
    const arrowsShown = this.drawArrows(viewport);
    probe.lap?.(ARROWS);
    boardClips.setTable(this.live.clips);
    boardStyles.send();
    // The page cards' tiles, and inside a page the card it was entered through while its chunks
    // load, or fading out after a swap in by the zoom (docs/specs/page-cards-tile.md)
    const fade = Math.max(0, 1 - (performance.now() - this.fadeStart) / ENTER_FADE_MS);

    if (fade > 0) {
      this.requestFrame();
    }

    const portalDraws = this.portals.update(
      this.insides,
      level,
      this.view,
      viewport,
      work.squares.some((place) => !this.meshes.has(chunkKey(place.cx, place.cy))),
      fade,
      this.selection.editing,
      this.live.clips.clipping === 0
        ? undefined
        : (card) => this.live.clipsAt(card, this.editor.fieldsOf(card) ?? {}),
      this.live.clips.fading === 0
        ? undefined
        : (card) =>
            this.live.clips.fadeOf(this.live.clips.slotFor(card, this.editor.fieldsOf(card) ?? {})),
    );

    // The boxes whose background is blurred: the texts under them are then the GPU's, which alone can
    // blur them
    const glass =
      (this.effects?.pickGlass(detailed ? squares : undefined, this.live, this.view, viewport) ??
        0) > 0;

    if (glass && !this.backdropAsked) {
      this.askBackdrop();
    }

    const blurred = glass && this.backdrop?.ready === true;
    this.blurred = blurred;

    if (
      !this.fontAsked &&
      (this.texts.wanted(this.view.scale, this.live) || this.selection.editing)
    ) {
      void this.askFont();
    }

    probe.lap?.(REST);
    // The browser draws the view's texts while they can be read (docs/specs/html-texts.md); the
    // GPU's are then neither built nor shown, a drag of 1 000 bricks laying none out
    const textsMode: TextsMode = this.gpuTexts
      ? 'gpu'
      : (this.htmlTexts?.update({
          view: this.view,
          viewport,
          source: this.live,
          edited: this.selection.editing,
          font: blurred ? undefined : this.brickFont,
          version: `${blurred ? 'blurred|' : ''}${String(this.live.edits)}|${String(this.chunksVersion)}|${String(
            this.editor.arrows.labelEdits,
          )}`,
          labels: this.view.scale >= SQUARES_MIN_SCALE ? this.editor.arrows : undefined,
        }) ?? 'gpu');
    const gpuTexts = textsMode === 'gpu';

    if (this.uploads.count > 0) {
      this.uploads.place(this.view, viewport);
    }
    const labelsShown =
      gpuTexts && this.view.scale >= SQUARES_MIN_SCALE && this.arrowLabels
        ? this.arrowLabels.update(
            this.editor.arrows,
            rect,
            this.view.scale,
            this.selection.editing,
            (layer, x, y) => {
              this.placeAt(layer, x, y, viewport, 1);
            },
          )
        : 0;

    if (this.arrowLabels && labelsShown === 0) {
      this.arrowLabels.layer.visible = false;
    }
    this.texts.layer.visible = gpuTexts;
    const texts = gpuTexts
      ? this.texts.update(work.squares, rect, this.view.scale, (container, cx, cy) => {
          this.place(container, cx, cy, viewport, 1);
        })
      : { drawn: 0, pending: false };
    const liveTexts = gpuTexts
      ? this.texts.updateLive(this.live, this.view.scale, (container, x, y) => {
          this.placeAt(container, x, y, viewport, 1);
        })
      : 0;

    probe.lap?.(TEXTS);
    this.stats.mode = this.view.scale < SQUARES_MIN_SCALE ? 'tiles' : 'squares';
    this.stats.drawnTiles = drawnTiles;
    this.stats.drawnSquares = drawnSquares;
    this.stats.textsMode = textsMode;
    this.stats.htmlTexts = this.htmlTexts?.count ?? 0;
    this.stats.drawnTexts = texts.drawn + liveTexts;

    return {
      // A glyph that found no room has some made as the next frame begins
      more: texts.pending || this.brickFont?.pages.short === true,
      calls:
        (gridShown ? 1 : 0) +
        (drawnTiles > 0 ? 1 : 0) +
        work.squares.length +
        strokeDraws +
        styledDraws +
        effectDraws +
        liveStrokesShown +
        imageDraws +
        iconDraws +
        plotDraws +
        portalDraws +
        (liveShown ? 1 : 0) +
        (drawingShown ? 1 : 0) +
        (arrowsShown ? 1 : 0) +
        (labelsShown > 0 ? 1 : 0),
    };
  }

  /**
   * setPages
   *
   * Args:    pages: the notebook's, with their settings
   * Purpose: the background and the grid of each page, and its cards' colour, as its settings say
   *          (docs/specs/page-settings.md), at the next frame
   */
  setPages(pages: readonly NotebookPage[]): void {
    this.looks.clear();
    this.pages = pages;
    this.countPages();

    for (const page of pages) {
      if (page.background || page.grid || page.gridStep || page.snap) {
        this.looks.set(page.region, pageLook(page));
      }
    }

    this.requestFrame();
  }

  // What each page's cards say of it: its type, and the values a page of variables holds
  private countPages(): void {
    const values = new Map<number, number>();

    for (const { home } of boardVariables.all()) {
      if (home !== undefined) {
        values.set(home, (values.get(home) ?? 0) + 1);
      }
    }

    this.cardPages.clear();

    for (const { id, region, kind = 'whiteboard' } of this.pages) {
      this.cardPages.set(region, { kind, values: values.get(id) ?? 0 });
    }

    this.requestFrame();
  }

  // The page's own background (docs/specs/page-settings.md); without one, inside a portal, the
  // board's background tinted with a quarter of its fill, so that one knows one is inside
  // (docs/specs/portals.md, item 6); set only when it changes
  private tintBackground(level: number): void {
    const own = this.looks.get(level)?.background;
    const fill = level === 0 ? undefined : this.insides.get(level)?.fill;
    const color =
      own ??
      (fill === undefined
        ? BOARD_BACKGROUND
        : mix(BOARD_BACKGROUND, boardPaints.rgba(FILL_ROW, fill) >>> 8, 0.5));

    if (color !== this.background) {
      this.background = color;
      this.gl.background.color = color;
    }
  }

  // The table of portals made again when the description or the frames the page holds may have
  // changed: a new description, a chunk arrived or left, or a frame edited; compared as numbers
  // and references, nothing made a frame
  refreshInsides(): void {
    if (
      this.board !== this.insidesBoard ||
      this.chunksVersion !== this.insidesChunks ||
      this.live.frameEdits !== this.insidesFrameEdits
    ) {
      this.insidesBoard = this.board;
      this.insidesChunks = this.chunksVersion;
      this.insidesFrameEdits = this.live.frameEdits;
      this.insides.rebuild(this.board.portals, this.live.insideFrames());
    }
  }

  // The live layer: its origin at the view's centre's chunk, the chunks it hid or showed a brick
  // in sent to the GPU again (their texts built again), its buffer sent when it changed, its
  // mesh placed; whether it draws a brick
  private drawLive(viewport: Viewport): boolean {
    this.live.setOrigin(this.view.centerX, this.view.centerY);

    for (const key of this.live.takeChangedChunks()) {
      const chunk = this.meshes.get(key);

      if (chunk) {
        updateChunkInstances(chunk.mesh);

        // A stroke hidden or shown in its chunk's strip
        for (const strokes of chunk.strokes) {
          updateStrokeVertices(strokes);
        }

        this.effects?.chunkChanged(key);
      }

      this.styled.refresh(key);
      this.texts.invalidate(key);
      this.chunksVersion += 1;
    }

    if (!this.liveMesh) {
      return false;
    }

    if (this.live.dirty) {
      this.live.dirty = false;
      setLiveInstances(this.liveMesh, this.live.instances, this.live.count);
      this.styled.setLive(this.live.drawn, this.live.instances);

      if (this.effects) {
        this.effects.gatherLive(this.live);
      } else if (
        this.live.drawn.some(({ fields }) => showsEffects(fields?.shadow, fields?.styleMore))
      ) {
        this.askEffects();
      }
    }

    this.placeAt(this.liveMesh, this.live.origin.x, this.live.origin.y, viewport, 1);

    this.live.markSent();

    return this.live.count > 0;
  }

  // The order a brick being drawn is shown at: over every brick; a frame, just under the lowest
  // brick it would hold, as it will be (docs/specs/layouts-without-limits.md, item 9)
  private drawingRank(drawing: BrickFields): number {
    if (drawing.shape !== SHAPE_FRAME) {
      return MAX_ORDER;
    }

    const rect = {
      minX: drawing.x,
      minY: drawing.y,
      maxX: drawing.x + drawing.width,
      maxY: drawing.y + drawing.height,
    };
    let lowest = MAX_ORDER;

    for (const met of bricksMeeting(this.live, rect)) {
      if (
        met.rank < lowest &&
        met.x >= rect.minX &&
        met.y >= rect.minY &&
        met.x + met.width <= rect.maxX &&
        met.y + met.height <= rect.maxY
      ) {
        lowest = met.rank;
      }
    }

    return lowest === MAX_ORDER ? lowest : lowest - 0.5;
  }

  // The brick being drawn with a shape's tool, in its place among the bricks: its instance written when the drag changed it, placed from its own corner so its floats
  // stay small; whether it is drawn
  private drawDrawing(viewport: Viewport): boolean {
    const mesh = this.drawingMesh;
    const drawing = this.creation.drawing;

    if (!mesh) {
      return false;
    }

    if (drawing !== this.drawingShown) {
      this.drawingShown = drawing;

      if (drawing) {
        // Drawn sharp whatever its look: its blurs show at the release (board-effects.ts)
        const sharp = drawing.styleMore ? { ...drawing, styleMore: '' } : drawing;
        writeLiveInstance(this.drawingInstance, 0, sharp, drawing, this.drawingRank(drawing));
      }

      setLiveInstances(mesh, this.drawingInstance, drawing ? 1 : 0);
    }

    if (!drawing) {
      return false;
    }

    this.placeAt(mesh, drawing.x, drawing.y, viewport, 1);

    return true;
  }

  // The live strokes and the Pencil's line under way (docs/specs/pencil.md): their strips written
  // again when one changed, placed at the live layer's origin; how many draws they take
  private drawLiveStrokes(viewport: Viewport): number {
    if (this.liveStrokes.length === 0) {
      return 0;
    }

    if (this.live.strokesDirty || this.pencil.version !== this.liveStrokesPencil) {
      this.live.strokesDirty = false;
      this.liveStrokesPencil = this.pencil.version;
      this.writeLiveStrokes();
    }

    this.pencil.drawn = this.pencil.version;

    let draws = 0;

    for (const mesh of this.liveStrokes) {
      this.placeAt(mesh, this.live.origin.x, this.live.origin.y, viewport, 1);
      draws += mesh.renderable ? 1 : 0;
    }

    return draws;
  }

  // The live strokes' strips written again, from the live layer's origin, and the Pencil's line
  // under way over every brick
  private writeLiveStrokes(): void {
    const origin = this.live.origin;
    const [pens, highlighters] = this.liveStrips;
    pens.reset();
    highlighters.reset();

    for (const brick of this.live.all) {
      const fields = brick.fields;

      if (fields?.shape !== SHAPE_STROKE) {
        continue;
      }

      const points = pointsOf(fields.points);
      const strip = points[2] === STROKE_HIGHLIGHTER ? highlighters : pens;
      const box = {
        x: fields.x - origin.x,
        y: fields.y - origin.y,
        width: fields.width,
        height: fields.height,
        angle: fields.angle,
      };
      strip.add(box, points, fields.color, brick.rank, brick.clip);
    }

    const drawing = this.pencil.drawing;

    if (drawing) {
      const { width, kind, color } = this.pencil.settings;
      const strip = kind === STROKE_HIGHLIGHTER ? highlighters : pens;

      for (const kept of keepStroke(drawing, width, kind, this.view.scale)) {
        const box = { ...kept, x: kept.x - origin.x, y: kept.y - origin.y };
        // In front of every brick
        strip.add(box, kept.points, color, MAX_ORDER);
      }
    }

    this.liveStrokes.forEach((mesh, i) => {
      setStrokeVertices(mesh, (i === 0 ? pens : highlighters).vertices());
    });
  }

  // The arrows: routed again where their ends moved, their buffer sent when it changed, their
  // mesh placed at their origin; drawn from the bricks' level up; whether it draws any
  private drawArrows(viewport: Viewport): boolean {
    const mesh = this.arrowsMesh;
    const arrows = this.editor.arrows;

    if (!mesh) {
      return false;
    }

    arrows.setOrigin(this.view.centerX, this.view.centerY);
    // The smallest label drawn at this zoom, none before the font is loaded: a line is cut around a label only while it is drawn
    arrows.setDrawnSizes(this.brickFont ? smallestLabel(this.view.scale) : Infinity);
    // Their colour follows the selection, read again only when it changed
    if (this.selection.version !== this.arrowsSelection) {
      this.arrowsSelection = this.selection.version;
      arrows.select(this.selection.selected);
    }

    // The routing area: the arrows near the view go around the bricks
    arrows.setArea(
      this.view.scale >= SQUARES_MIN_SCALE ? visibleRect(this.view, viewport) : undefined,
    );
    this.editor.clipArrows();
    arrows.update();

    if (arrows.dirty) {
      setArrowInstances(this.gl, mesh, arrows);
      arrows.clean();
    }

    const shown = this.view.scale >= SQUARES_MIN_SCALE && arrows.used > 0;
    this.placeAt(mesh, arrows.origin.x, arrows.origin.y, viewport, 1);
    setArrowsOrigin(mesh, arrows.origin.x, arrows.origin.y);
    mesh.visible = shown;

    return shown;
  }

  // Leaves each mark at the first frame drawn with all it waits for
  private markProgress(): void {
    if (!this.previewMarked && this.previewSettled) {
      this.previewMarked = true;
      this.stats.previewAt = performance.mark(PREVIEW_MARK).startTime;
    }

    if (!this.squaresMarked && this.loaded.size === this.board.chunks.length) {
      this.squaresMarked = true;
      this.stats.squaresAt = performance.mark(SQUARES_MARK).startTime;
      // The arrows' shader compiled once the board is open, when the page is idle: off the
      // opening's path, before the first arrow is drawn (a board with arrows draws it at once)
      requestIdleCallback(
        () => {
          this.warmArrows();
        },
        { timeout: 2_000 },
      );
      this.prepareSurfaces();
    }

    // The frame's arrows were routed before (drawArrows)
    if (
      !this.arrowsMarked &&
      this.arrowsLoaded &&
      this.squaresMarked &&
      !this.editor.arrows.pending
    ) {
      this.arrowsMarked = true;
      performance.mark(ARROWS_MARK);
    }
  }

  // The surfaces of the pages not shown yet got ready once every chunk is there, one each time the page has nothing else
  // to do: a page that holds some opens without waiting for their triangles
  private prepareSurfaces(): void {
    if (this.squaresMarked && this.surfaces) {
      requestIdleCallback(() => {
        if (!this.abort.signal.aborted && this.surfaces?.prepare(this.live.loadedChunks)) {
          this.prepareSurfaces();
        }
      });
    }
  }

  // Compiles the arrows' shader by drawing one instance that draws nothing, into a texture of
  // one pixel: drawn on the screen, it would clear the board until the next frame, which an idle
  // page does not draw
  private warmArrows(): void {
    if (this.abort.signal.aborted) {
      return;
    }

    const nothing = new Float32Array(ARROW_INSTANCE_FLOATS);
    nothing[8] = KIND_NONE;
    const arrows = createArrowsMesh(nothing, 1);
    const target = RenderTexture.create({ width: 1, height: 1 });
    this.gl.render({ container: arrows, target });
    target.destroy(true);
    arrows.geometry.getBuffer('aEnds').destroy();
    arrows.destroy();
  }

  // Shows a tile or a chunk: its origin moved and scaled by the view, in doubles
  private place(item: Container, cx: number, cy: number, viewport: Viewport, unit: number): void {
    this.placeAt(item, cx * CHUNK_SIZE, cy * CHUNK_SIZE, viewport, unit);
  }

  // Shows an item whose origin is the board point (x, y)
  private placeAt(item: Container, x: number, y: number, viewport: Viewport, unit: number): void {
    const { centerX, centerY, scale } = this.view;
    item.visible = true;
    item.position.set(
      (x - centerX) * scale + viewport.width / 2,
      (y - centerY) * scale + viewport.height / 2,
    );
    item.scale.set(scale * unit);
  }

  // Asks for the preview atlas, one request for the whole board; a newer one replaces it
  private askPreview(): void {
    const rev = this.previewRev;
    void loadPreview(this.board.version, rev, this.abort.signal).then(
      (atlas) => {
        if (rev === this.previewRev) {
          this.addPreview(atlas);
        } else {
          atlas.destroy(true);
        }
      },
      () => {
        // A preview that fails leaves the places empty: the squares come in its stead
        this.previewSettled = true;
        this.requestFrame();
      },
    );
  }

  // The atlas cut into a sprite a chunk, all sharing its texture
  private addPreview(atlas: Texture): void {
    if (this.abort.signal.aborted) {
      return;
    }

    // The previous atlas's tiles, if any, and the texture they share
    const old = [...this.tiles.values()];
    this.stats.gpuBytes -= this.stats.tileBytes;
    this.tiles.clear();
    old[0]?.texture.source.destroy();

    for (const sprite of old) {
      sprite.destroy();
    }

    for (const { cx, cy, texture } of cutPreview(atlas, this.board.preview)) {
      const sprite = new Sprite(texture);
      sprite.visible = false;
      this.tileLayer.addChild(sprite);
      this.tiles.set(chunkKey(cx, cy), sprite);
    }

    // The atlas's GPU memory, with its mipmaps (a third more)
    const { pixelWidth, pixelHeight } = atlas.source;
    this.stats.tileBytes = (pixelWidth * pixelHeight * 4 * 4) / 3;
    this.stats.gpuBytes += this.stats.tileBytes;
    this.previewSettled = true;
    this.requestFrame();
  }

  // Asks the worker for the next chunks, as many as the queue leaves room for
  private askChunks(): void {
    const seen = visibleRect(this.view, this.viewport);
    const next = nextChunks(
      this.pending,
      this.inFlight,
      this.prefetch.length === 0 ? seen : [seen, ...this.prefetch],
    );

    if (next.length === 0) {
      return;
    }

    this.pending = this.pending.filter((chunk) => !next.includes(chunk));

    for (const chunk of next) {
      this.inFlight += 1;
      const key = chunkKey(chunk.cx, chunk.cy);
      this.loading.set(key, chunk.rev);
      void this.loader.load(chunkUrl(this.board.version, chunk.cx, chunk.cy, chunk.rev)).then(
        (loaded) => {
          this.inFlight -= 1;
          this.arrived.push({ key, place: chunk, chunk: loaded });
          this.requestFrame();
          this.loadAsleep();
        },
        (error: unknown) => {
          // A chunk that fails (or a revision baked over meanwhile) is asked for again once the
          // board is read again, at the revision it gives it then, at once if it was read since:
          // its tile, or its older bytes, show meanwhile.
          // One this front cannot read is not asked for again at that revision, and said.
          this.inFlight -= 1;
          this.loadingOver(key, chunk.rev);

          if (error instanceof UnreadableChunk) {
            this.noteUnreadable(() => this.unreadableChunks.set(key, chunk.rev));
            this.requestFrame();
          } else if (!this.abort.signal.aborted) {
            const now = this.board.chunks.find(
              (other) => other.cx === chunk.cx && other.cy === chunk.cy,
            );

            if (now && !this.isPending(now) && this.loadedRevs.get(key) !== now.rev) {
              (now.rev === chunk.rev ? this.refused : this.pending).push(now);
            }

            this.requestFrame();
          }
        },
      );
    }
  }

  // The arrived chunks to the GPU, as a game streams its world: as many as fit in UPLOAD_BUDGET_MS
  // of this frame, one at least; each buffer uploaded here, timed, rather than at the render
  private uploadArrived(): void {
    if (this.arrived.length > 0 && this.uploadSome()) {
      // The frames and the halo of the bricks another page moved, drawn where they are now
      this.overlay.again();
      this.onBaked();
    }
  }

  // Those uploaded within the frame's budget; gives whether one replaced a chunk held
  private uploadSome(): boolean {
    const start = performance.now();
    let replaced = false;

    do {
      const next = this.arrived.shift();

      if (!next) {
        return replaced;
      }

      this.loadingOver(next.key, next.place.rev);
      const current = this.board.chunks.find(
        (chunk) => chunk.cx === next.place.cx && chunk.cy === next.place.cy,
      );

      // Baked over, or emptied, while it loaded: its newer revision asked for, if any
      if (current?.rev !== next.place.rev) {
        if (current && !this.isPending(current) && !this.isLoadingNow(current)) {
          this.pending.push(current);
        }

        continue;
      }

      // A chunk baked again replaces its older bytes
      replaced ||= this.meshes.has(next.key);
      this.dropChunk(next.key);
      const { instances, ids, texts, order, byId } = next.chunk;

      // The average colours of its pictures, drawn while they load (docs/specs/images.md)
      if (next.chunk.images) {
        next.chunk.images.hashes.forEach((hash, i) => {
          this.editor.imageAverages.set(hash, next.chunk.images?.averages[i] ?? 0);
        });
      }
      // The frames its bricks are drawn within: which slots only the page knows
      const frames = this.live.clips.chunkSlots(next.chunk.parents, ids.length, {
        ...next.place,
        instances,
        ids,
      });

      if (frames && next.chunk.strokes) {
        holdStrokes(next.chunk.strokes, next.chunk.points, frames);
      }

      const mesh = createChunkMesh(this.kit, instances, order, frames);
      // The bricks drawn first, in any order: the depth test ranks them by their orders
      // (docs/specs/stacking-order.md)
      mesh.zIndex = 0;
      this.gl.buffer.updateBuffer(mesh.geometry.getBuffer('aRect'));
      this.gl.buffer.updateBuffer(mesh.geometry.getBuffer('aRank'));
      this.gl.buffer.updateBuffer(mesh.geometry.getBuffer('aClip'));
      mesh.visible = false;
      this.squareLayer.addChild(mesh);
      const strokes = this.addStrokes(next.chunk.strokes);
      const strokeBytes = next.chunk.strokes
        ? next.chunk.strokes.pen.byteLength + next.chunk.strokes.highlighter.byteLength
        : 0;
      const { cx, cy } = next.place;
      // The styles first: the effects follow them
      const styles = this.styled.add(next.key, next.chunk, frames);
      const effectBytes =
        this.styled.bytesOf(next.key) +
        this.addEffects(next.key, cx, cy, next.chunk, frames, styles);
      const frameBytes = frames?.byteLength ?? 0;
      this.meshes.set(next.key, {
        place: next.place,
        mesh,
        strokes,
        count: instances.byteLength / INSTANCE_BYTES,
        // Its instances, its ranks and its frames (float32, one a brick), its strokes and its effects
        bytes: instances.byteLength + order.byteLength + frameBytes + strokeBytes + effectBytes,
      });
      this.texts.add(next.place, next.chunk, frames);
      this.chunksVersion += 1;
      // The live bricks it holds hidden in it, before its first frame
      this.live.addChunk({
        key: next.key,
        cx: next.place.cx,
        cy: next.place.cy,
        instances,
        ids,
        texts,
        points: next.chunk.points,
        strokes: next.chunk.strokes,
        order,
        byId,
        groups: next.chunk.groups,
        images: next.chunk.images,
        icons: next.chunk.icons,
        insides: next.chunk.insides,
        layouts: next.chunk.layouts,
        parents: next.chunk.parents,
        frames,
        styles,
        extras: next.chunk.extras,
        textColors: next.chunk.textColors,
        large: next.chunk.large,
      });
      // The arrows anchored to its bricks routed from them
      this.editor.arrows.bricksArrived(next.place.cx, next.place.cy, ids, instances);
      this.loaded.add(next.key);
      this.loadedRevs.set(next.key, next.place.rev);
      this.stats.loadedObjects += instances.byteLength / INSTANCE_BYTES;
      this.stats.loadedChunks = this.loaded.size;
      this.stats.gpuBytes +=
        instances.byteLength + order.byteLength + frameBytes + strokeBytes + effectBytes;
      this.settle();
    } while (this.uploadAll || performance.now() - start < UPLOAD_BUDGET_MS);

    return replaced;
  }

  // A chunk's strokes' meshes, their buffers uploaded now: the pens' after the bricks, the
  // highlighters' (blended, writing no depth) after everything that writes depth, the live bricks
  // included, those it holds
  private addStrokes(strokes: ChunkStrokes | undefined): Mesh<Geometry, Shader>[] {
    if (!strokes) {
      return [];
    }

    return [strokes.pen, strokes.highlighter].flatMap((vertices, i) => {
      if (vertices.byteLength < STROKE_VERTEX_BYTES) {
        return [];
      }

      // The buffer the live layer changes in place to hide a stroke: written again when it does
      const mesh = createStrokeMesh(this.strokesKit, new Float32Array(vertices), i === 1);
      mesh.zIndex = i === 1 ? Number.MAX_SAFE_INTEGER : 1;
      mesh.visible = false;
      this.gl.buffer.updateBuffer(mesh.geometry.getBuffer('aCentre'));
      this.squareLayer.addChild(mesh);
      return [mesh];
    });
  }

  // The canvas drawn again at the screen's density when it changes: a window moved to another
  // screen, or the page zoomed by the browser (docs/specs/text-sharpness.md). A media query
  // matches the current ratio alone, so it is asked again at each change.
  private followDensity(): void {
    const ratio = window.devicePixelRatio;
    const query = window.matchMedia(`(resolution: ${String(ratio)}dppx)`);
    const changed = (): void => {
      query.removeEventListener('change', changed);
      this.setResolution(window.devicePixelRatio);
      this.followDensity();
    };
    query.addEventListener('change', changed);
    this.stopDensity = () => {
      query.removeEventListener('change', changed);
    };
  }

  // Every layer drawn in device pixels set to the new ratio, the canvas resized to it
  private setResolution(ratio: number): void {
    if (ratio === this.gl.resolution || ratio <= 0) {
      return;
    }

    this.gl.resolution = ratio;
    this.grid?.setResolution(ratio);
    this.overlay.setRatio(ratio);
    this.resize();
  }

  // The canvas follows the host; the owner is told, so its view keeps its centre
  private resize(): void {
    this.gl.resize(this.host.clientWidth, this.host.clientHeight);
    this.onResize(this.viewport);
    this.requestFrame();
  }
}

const NO_RECTS: readonly Rect[] = [];

// The side of the parts a picture is drawn in, in pixels: every graphics card holds it
const PICTURE_SIDE = 2_048;

/**
 * boundsOf
 *
 * Args:    board: a description
 * Returns: its bricks' bounds, undefined for a board without a brick baked (the view then shows
 * the origin at 100 %, docs/specs/interface-shell.md)
 */
export function boundsOf(board: BoardDescription): Rect | undefined {
  return board.count > 0 ? board.bounds : undefined;
}

// The programs a part of the stage draws with, drawn yet or not
function programsIn(part: Container | undefined): GlProgram[] {
  const own = part instanceof Mesh ? (part as Mesh).shader?.glProgram : undefined;
  return [...(own ? [own] : []), ...(part?.children.flatMap(programsIn) ?? [])];
}
