// The board over HTTP (docs/specs/engine-optimisation.md, API; docs/specs/live-layer.md): its
// description first, then its baked chunks and preview atlas, sent as stored, the changes the
// pages save, and its title (docs/specs/interface-shell.md). A chunk or the preview never changes for a revision, so the browser keeps them for
// good; a version or revision that is no longer the board's answers 404, and the page reads the
// description again. Every batch saved asks the baker to bake the chunks it touched.
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { ChangeError, parseChanges } from '@applied/contracts/change';
import { parseTitle, TitleError } from '@applied/contracts/title';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { BoardBaker } from './board.baker.js';
import { BatchError, saveChanges, type SavedBatch } from './board.changes.js';
import {
  AssetCache,
  readBoardSince,
  writeTitle,
  type BoardDescription,
  type KnownBoard,
} from './board.store.js';

const gunzipAsync = promisify(gunzip);

/** What a chunk or the preview says to every cache: kept a year, never revalidated. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * BoardController
 *
 * Usage:  the routes of the board, under /v1/board.
 * Fields:
 *   - dataSource: the open pool the board is read from
 */
@Controller('v1/board')
export class BoardController {
  // The description last read, sent again while the board's state is the same
  private described: KnownBoard | null = null;
  // The current version's chunks and preview, once read
  private readonly assets: AssetCache;

  constructor(
    private readonly dataSource: DataSource,
    private readonly baker: BoardBaker,
  ) {
    this.assets = new AssetCache(dataSource);
  }

  /**
   * describe
   *
   * Args:    ifNoneMatch: the request's If-None-Match; response: for the status and headers
   * Returns: 200 with the board's description (version, changes, count, bounds, chunks, preview,
   * live changes, title), or `{ count: 0 }` when there is no board; 304 when If-None-Match names
   * its state (ETag "version.seq.baked.preview.title"); never kept by the browser without asking, the state may
   * change at any change, bake or seed (the API checks it at every request, and keeps the rest)
   */
  @Get()
  async describe(
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BoardDescription | { count: 0 } | undefined> {
    this.described = await readBoardSince(this.dataSource, this.described);
    response.setHeader('Cache-Control', 'no-cache');

    if (!this.described) {
      return { count: 0 };
    }

    const etag = `"${this.described.state.tag}"`;
    response.setHeader('ETag', etag);

    if (ifNoneMatch === etag) {
      response.status(304);
      return undefined;
    }

    return this.described.description;
  }

  /**
   * change
   *
   * Args:    version: the board's version the page changed; body: `{ changes: [...] }`
   * Returns: 200 with the batch's last change number and the created bricks' ids; 400 for a
   * change out of the brick's limits, 404 for a brick that no longer exists, 409 when the board
   * was seeded again: nothing written then
   */
  @Post(':version/changes')
  @HttpCode(200)
  async change(
    @Param('version', ParseIntPipe) version: number,
    @Body() body: unknown,
  ): Promise<SavedBatch> {
    let saved: SavedBatch;

    try {
      saved = await saveChanges(this.dataSource, version, parseChanges(body));
    } catch (error) {
      if (error instanceof ChangeError) {
        throw new BadRequestException(error.message);
      }

      if (error instanceof BatchError) {
        throw error.status === 404
          ? new NotFoundException(error.message)
          : error.status === 400
            ? new BadRequestException(error.message)
            : new ConflictException(error.message);
      }

      throw error;
    }

    this.baker.changed();

    return saved;
  }

  /**
   * title
   *
   * Args:    body: `{ title }`
   * Returns: 200 with the title saved, trimmed; 400 for an empty title or one longer than
   * MAX_TITLE_LENGTH characters; 404 when there is no board
   */
  @Put('title')
  async title(@Body() body: unknown): Promise<{ title: string }> {
    let title: string;

    try {
      title = parseTitle(body);
    } catch (error) {
      if (error instanceof TitleError) {
        throw new BadRequestException(error.message);
      }

      throw error;
    }

    const saved = await writeTitle(this.dataSource, title);

    if (saved === null) {
      throw new NotFoundException('No board.');
    }

    return { title: saved };
  }

  /**
   * chunk
   *
   * Args:
   *   - version, cx, cy, rev: the board's version, the chunk and its revision
   *   - acceptEncoding:  the request's Accept-Encoding header
   *   - response:        the response, for its headers (Nest still sends the body)
   *
   * Returns: 200 with the chunk's stored bytes as they are (kept in memory once read), gzip
   * (ungzipped only for a client that refuses gzip); 404 when the version is not the current one
   * or the chunk has no such revision
   */
  @Get(':version/chunks/:cx/:cy/:rev')
  async chunk(
    @Param('version', ParseIntPipe) version: number,
    @Param('cx', ParseIntPipe) cx: number,
    @Param('cy', ParseIntPipe) cy: number,
    @Param('rev', ParseIntPipe) rev: number,
    @Headers('accept-encoding') acceptEncoding: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const bytes = await this.assets.chunk(version, cx, cy, rev);

    if (!bytes) {
      throw new NotFoundException(
        bytes === undefined ? 'Not the board’s current version.' : 'No such chunk.',
      );
    }

    response.setHeader('Cache-Control', IMMUTABLE);
    response.setHeader('Vary', 'Accept-Encoding');

    if (!acceptsGzip(acceptEncoding)) {
      return new StreamableFile(await gunzipAsync(bytes), { type: 'application/octet-stream' });
    }

    response.setHeader('Content-Encoding', 'gzip');

    return new StreamableFile(bytes, { type: 'application/octet-stream' });
  }

  /**
   * arrows
   *
   * Args:
   *   - version, rev:   the board's version and the arrows snapshot's revision
   *   - acceptEncoding: the request's Accept-Encoding header
   *   - response:       the response, for its headers
   *
   * Returns: 200 with the snapshot of every arrow (docs/specs/arrows.md), gzip as the chunks;
   * 404 when the version is not the current one or the snapshot has no such revision
   */
  @Get(':version/arrows/:rev')
  async arrows(
    @Param('version', ParseIntPipe) version: number,
    @Param('rev', ParseIntPipe) rev: number,
    @Headers('accept-encoding') acceptEncoding: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const bytes = await this.assets.arrows(version, rev);

    if (!bytes) {
      throw new NotFoundException(
        bytes === undefined ? 'Not the board’s current version.' : 'No such arrows snapshot.',
      );
    }

    response.setHeader('Cache-Control', IMMUTABLE);
    response.setHeader('Vary', 'Accept-Encoding');

    if (!acceptsGzip(acceptEncoding)) {
      return new StreamableFile(await gunzipAsync(bytes), { type: 'application/octet-stream' });
    }

    response.setHeader('Content-Encoding', 'gzip');

    return new StreamableFile(bytes, { type: 'application/octet-stream' });
  }

  /**
   * preview
   *
   * Args:    version, rev: the board's version and the preview's revision; response: sent here
   * Returns: 200 with the preview atlas's PNG (kept in memory once read); 404 when the version is
   * not the current one or the preview has another revision
   */
  @Get(':version/preview/:rev.png')
  async preview(
    @Param('version', ParseIntPipe) version: number,
    @Param('rev', ParseIntPipe) rev: number,
    @Res() response: Response,
  ): Promise<void> {
    const png = await this.assets.preview(version, rev);

    if (!png) {
      throw new NotFoundException('Not the board’s current preview.');
    }

    response.setHeader('Cache-Control', IMMUTABLE);
    response.type('png').send(png);
  }
}

/**
 * acceptsGzip
 *
 * Args:    header: an Accept-Encoding header, if any
 * Returns: whether it lists gzip without refusing it (q=0)
 */
export function acceptsGzip(header: string | undefined): boolean {
  return (header ?? '').split(',').some((part) => {
    const [coding, ...parameters] = part.trim().toLowerCase().split(';');

    return (
      (coding === 'gzip' || coding === '*') &&
      !parameters.some((parameter) => /^q=0(\.0{0,3})?$/.test(parameter.trim()))
    );
  });
}
