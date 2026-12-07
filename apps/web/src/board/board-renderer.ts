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
// renderer draws the stage itself, as a game's loop does.
import { BOARD_BACKGROUND, CHUNK_SIZE } from '@applied/contracts/chunk';
import { Container, Sprite, Texture, WebGLRenderer } from 'pixi.js';
import { chunkUrl, type BoardDescription } from '../api/client.js';
import { createBricksKit, createChunkMesh, type BricksKit } from './board-bricks.js';
import { BoardTexts } from './board-texts.js';
import { cutPreview, loadPreview, TILE_PX } from './board-tiles.js';
import { installBrickFont } from './brick-font.js';
import { orderBases } from './depth.js';
import { fitView, visibleRect, type View, type Viewport } from './camera.js';
import { createChunkLoader, type ChunkLoader, type LoadedChunk } from './chunk-load.js';
import { nextChunks } from './chunk-queue.js';
import { chunkKey, INSTANCE_BYTES } from './gpu-layout.js';
import { frameWork, SQUARES_MIN_SCALE, type Place } from './levels.js';

/**
 * The User Timing marks the renderer leaves, once each, for the benchmark: at the frame where every
 * preview has arrived, and at the frame where every chunk is on the GPU.
 */
export const PREVIEW_MARK = 'board:preview';
export const SQUARES_MARK = 'board:squares';

// The time a frame may spend uploading chunks: well within its 16.7 ms
const UPLOAD_BUDGET_MS = 4;

// The GPU memory of a preview tile with its mipmaps (a third more)
const TILE_GPU_BYTES = (TILE_PX * TILE_PX * 4 * 4) / 3;

/**
 * RenderStats
 *
 * Usage:  what the last frame drew and what is loaded, for the stats overlay.
 * Fields:
 *   - mode:                         'tiles' below 1/64 px per unit, else 'squares'
 *   - drawnSquares, totalSquares:   the squares of the chunks drawn, and of the board
 *   - drawnTexts:                   the texts drawn
 *   - loadedChunks, totalChunks:    the chunks on the GPU, and of the board
 *   - drawnTiles:                   the preview tiles drawn
 *   - drawCalls:                    the draw calls of the frame: a chunk each, one for the
 *                                   tiles (one atlas, one batch)
 *   - gpuBytes:                     the GPU memory of the squares and the tiles
 */
export interface RenderStats {
  mode: 'tiles' | 'squares';
  drawnSquares: number;
  totalSquares: number;
  drawnTexts: number;
  loadedChunks: number;
  totalChunks: number;
  drawnTiles: number;
  drawCalls: number;
  gpuBytes: number;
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
  private frame: number | undefined;
  // Once PixiJS is initialised: frames are drawn, the host's size followed
  private ready = false;
  private observer: ResizeObserver | undefined;
  private readonly stage = new Container();
  private readonly tileLayer = new Container();
  private readonly squareLayer = new Container();
  private readonly texts = new BoardTexts();
  private readonly abort = new AbortController();
  private readonly kit: BricksKit;
  // The rank of each chunk's first brick in the drawing order, by chunk key (depth.ts)
  private readonly orderBases: Map<string, number>;
  private readonly loader: ChunkLoader;
  // The chunks: waiting to be asked for, loading, arrived (to upload), and on the GPU
  private pending: BoardDescription['chunks'];
  private inFlight = 0;
  private readonly arrived: { key: string; place: Place; chunk: LoadedChunk }[] = [];
  private readonly loaded = new Set<string>();
  private readonly meshes = new Map<string, { place: Place; mesh: Container; count: number }>();
  // The preview tiles, cut from the atlas once it arrives; whether it came, or failed
  private readonly tiles = new Map<string, Sprite>();
  private previewSettled = false;
  private fontAsked = false;
  // The marks already left
  private previewMarked = false;
  private squaresMarked = false;

  private constructor(
    private readonly gl: WebGLRenderer,
    private readonly host: HTMLElement,
    private readonly board: BoardDescription,
    private readonly onResize: (viewport: Viewport) => void,
  ) {
    this.kit = createBricksKit();
    this.orderBases = orderBases(board.chunks, chunkKey);
    this.loader = createChunkLoader();
    this.pending = [...board.chunks];
    // The view the engine will set first: the whole board in the host
    this.view = fitView(board.bounds, this.viewport);
    this.stats = {
      mode: 'tiles',
      drawnSquares: 0,
      totalSquares: board.count,
      drawnTexts: 0,
      loadedChunks: 0,
      totalChunks: board.chunks.length,
      drawnTiles: 0,
      drawCalls: 0,
      gpuBytes: 0,
    };
    this.askPreview();
    this.askChunks();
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

  /** The canvas, for the controls to listen to. */
  get canvas(): HTMLCanvasElement {
    return this.gl.canvas;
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

  /**
   * destroy
   *
   * Purpose: stops the loads and the worker, removes the canvas, frees the GPU's resources
   */
  destroy(): void {
    this.stopLoads();
    this.observer?.disconnect();

    if (this.frame !== undefined) {
      cancelAnimationFrame(this.frame);
    }

    this.stage.destroy({ children: true, texture: true, textureSource: true });
    this.gl.destroy({ removeView: true });
  }

  // PixiJS initialised: the canvas in the host, its size followed, the first frame asked for
  private start(): void {
    this.warmShaders();
    this.host.appendChild(this.gl.canvas);
    this.squareLayer.sortableChildren = true;
    this.stage.addChild(this.tileLayer, this.squareLayer, this.texts.layer);
    // The depth test passes when nearer or equal: each brick over those before it, each text over
    // its own brick (depth.ts); PixiJS never sets the function itself
    const context = this.gl.gl;
    context.depthFunc(context.LEQUAL);
    this.observer = new ResizeObserver(() => {
      this.resize();
    });
    this.observer.observe(this.host);
    this.ready = true;
    this.requestFrame();
  }

  // Compiles the two shaders the board draws with, a sprite's and the bricks', by drawing
  // nothing with each: a frame off the screen, while the atlas and the chunks are still on their
  // way, rather than at the first frame that shows them (as a game warms its shaders on loading)
  private warmShaders(): void {
    const warm = new Container();
    const sprite = new Sprite(Texture.WHITE);
    // One brick of size 0: covering nothing, drawn transparent
    const mesh = createChunkMesh(this.kit, new ArrayBuffer(INSTANCE_BYTES), 0);
    sprite.position.set(-10, -10);
    warm.addChild(sprite, mesh);
    this.gl.render(warm);
    mesh.geometry.getBuffer('aRect').destroy();
    warm.destroy({ children: true });
  }

  // Loads Inter and turns it into the distance-field font, at the first frame a text may be read (none
  // can at the opening's view, which keeps it off the opening's path); the texts show once it is
  // ready, the board drawn meanwhile. A font that fails leaves the bricks without their texts
  private askFont(): void {
    void installBrickFont().then(
      (font) => {
        if (!this.abort.signal.aborted) {
          this.texts.setFont(font);
          this.requestFrame();
        }
      },
      () => undefined,
    );
  }

  private stopLoads(): void {
    this.abort.abort();
    this.loader.destroy();
  }

  // One frame at the next animation frame, whatever the number of changes before it; none before
  // PixiJS is ready (what arrives waits, start() asks for the first frame)
  private requestFrame(): void {
    if (!this.ready) {
      return;
    }

    this.frame ??= requestAnimationFrame(() => {
      this.frame = undefined;
      this.draw();
    });
  }

  // Uploads the arrived chunks the budget allows, places and shows what the level of detail asks for, asks
  // for more chunks, renders
  private draw(): void {
    const viewport = this.viewport;
    const rect = visibleRect(this.view, viewport);
    this.uploadArrived();
    const work = frameWork(
      rect,
      this.view.scale,
      this.board.bounds,
      this.board.chunks,
      this.loaded,
    );

    for (const sprite of this.tiles.values()) {
      sprite.visible = false;
    }

    for (const { mesh } of this.meshes.values()) {
      mesh.visible = false;
    }

    let drawnTiles = 0;

    for (const { cx, cy } of work.tiles) {
      const sprite = this.tiles.get(chunkKey(cx, cy));

      if (sprite) {
        this.place(sprite, cx, cy, viewport, CHUNK_SIZE / TILE_PX);
        drawnTiles += 1;
      }
    }

    let drawnSquares = 0;

    for (const { cx, cy } of work.squares) {
      const chunk = this.meshes.get(chunkKey(cx, cy));

      if (chunk) {
        this.place(chunk.mesh, cx, cy, viewport, 1);
        drawnSquares += chunk.count;
      }
    }

    if (!this.fontAsked && this.texts.wanted(this.view.scale)) {
      this.fontAsked = true;
      this.askFont();
    }

    const texts = this.texts.update(work.squares, rect, this.view.scale, (container, cx, cy) => {
      this.place(container, cx, cy, viewport, 1);
    });

    this.stats.mode = this.view.scale < SQUARES_MIN_SCALE ? 'tiles' : 'squares';
    this.stats.drawnTiles = drawnTiles;
    this.stats.drawnSquares = drawnSquares;
    this.stats.drawnTexts = texts.drawn;
    this.stats.drawCalls = (drawnTiles > 0 ? 1 : 0) + work.squares.length;
    this.askChunks();
    this.gl.render(this.stage);
    this.markProgress();

    if (this.arrived.length > 0 || texts.pending) {
      this.requestFrame();
    }
  }

  // Leaves each mark at the first frame drawn with all it waits for
  private markProgress(): void {
    if (!this.previewMarked && this.previewSettled) {
      this.previewMarked = true;
      performance.mark(PREVIEW_MARK);
    }

    if (!this.squaresMarked && this.loaded.size === this.board.chunks.length) {
      this.squaresMarked = true;
      performance.mark(SQUARES_MARK);
    }
  }

  // Shows a tile or a chunk: its origin moved and scaled by the view, in doubles
  private place(item: Container, cx: number, cy: number, viewport: Viewport, unit: number): void {
    const { centerX, centerY, scale } = this.view;
    item.visible = true;
    item.position.set(
      (cx * CHUNK_SIZE - centerX) * scale + viewport.width / 2,
      (cy * CHUNK_SIZE - centerY) * scale + viewport.height / 2,
    );
    item.scale.set(scale * unit);
  }

  // Asks for the preview atlas, one request for the whole board
  private askPreview(): void {
    void loadPreview(this.board.version, this.abort.signal).then(
      (atlas) => {
        this.addPreview(atlas);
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

    for (const { cx, cy, texture } of cutPreview(atlas, this.board.preview)) {
      const sprite = new Sprite(texture);
      sprite.visible = false;
      this.tileLayer.addChild(sprite);
      this.tiles.set(chunkKey(cx, cy), sprite);
    }

    this.stats.gpuBytes += this.tiles.size * TILE_GPU_BYTES;
    this.previewSettled = true;
    this.requestFrame();
  }

  // Asks the worker for the next chunks, as many as the queue leaves room for
  private askChunks(): void {
    const next = nextChunks(this.pending, this.inFlight, visibleRect(this.view, this.viewport));

    if (next.length === 0) {
      return;
    }

    this.pending = this.pending.filter((chunk) => !next.includes(chunk));

    for (const chunk of next) {
      this.inFlight += 1;
      const key = chunkKey(chunk.cx, chunk.cy);
      void this.loader.load(chunkUrl(this.board.version, chunk.cx, chunk.cy)).then(
        (loaded) => {
          this.inFlight -= 1;
          this.arrived.push({ key, place: chunk, chunk: loaded });
          this.requestFrame();
        },
        () => {
          // A chunk that fails is asked for again later: its tile shows meanwhile
          this.inFlight -= 1;

          if (!this.abort.signal.aborted) {
            this.pending.push(chunk);
            this.requestFrame();
          }
        },
      );
    }
  }

  // The arrived chunks to the GPU, as a game streams its world: as many as fit in UPLOAD_BUDGET_MS
  // of this frame, one at least; each buffer uploaded here, timed, rather than at the render
  private uploadArrived(): void {
    const start = performance.now();

    do {
      const next = this.arrived.shift();

      if (!next) {
        return;
      }

      const { instances, texts } = next.chunk;
      const orderBase = this.orderBases.get(next.key) ?? 0;
      const mesh = createChunkMesh(this.kit, instances, orderBase);
      // The chunks drawn in the board's order, whatever their arrival's
      mesh.zIndex = orderBase;
      this.gl.buffer.updateBuffer(mesh.geometry.getBuffer('aRect'));
      mesh.visible = false;
      this.squareLayer.addChild(mesh);
      this.meshes.set(next.key, {
        place: next.place,
        mesh,
        count: instances.byteLength / INSTANCE_BYTES,
      });
      this.texts.add(next.place, instances, texts, orderBase);
      this.loaded.add(next.key);
      this.stats.loadedChunks = this.loaded.size;
      this.stats.gpuBytes += instances.byteLength;
    } while (performance.now() - start < UPLOAD_BUDGET_MS);
  }

  // The canvas follows the host; the owner is told, so its view keeps its centre
  private resize(): void {
    this.gl.resize(this.host.clientWidth, this.host.clientHeight);
    this.onResize(this.viewport);
    this.requestFrame();
  }
}
