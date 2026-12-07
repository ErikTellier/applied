// The board over HTTP (docs/specs/engine-optimisation.md, API): its description first, then its
// baked chunks and preview atlas, sent as stored. Chunks and the preview never change for a version, so
// the browser keeps them for good; a version that is no longer the board's answers 404, and the
// page reads the description again.
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import {
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  ParseIntPipe,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { AssetCache, readBoardSince, type BoardDescription } from './board.store.js';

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
  // The description last read, sent again while its version is the board's
  private described: BoardDescription | null = null;
  // The current version's chunks and preview, once read
  private readonly assets: AssetCache;

  constructor(private readonly dataSource: DataSource) {
    this.assets = new AssetCache(dataSource);
  }

  /**
   * describe
   *
   * Returns: 200 with the board's description (version, count, bounds, chunks), or
   * `{ count: 0 }` for an empty board; never cached by the browser, the version may change at
   * any seed (the API checks it at every request, and keeps the rest)
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  async describe(): Promise<BoardDescription | { count: 0 }> {
    this.described = await readBoardSince(this.dataSource, this.described);

    return this.described ?? { count: 0 };
  }

  /**
   * chunk
   *
   * Args:
   *   - version, cx, cy: the board's version and the chunk
   *   - acceptEncoding:  the request's Accept-Encoding header
   *   - response:        the response, for its headers (Nest still sends the body)
   *
   * Returns: 200 with the chunk's stored bytes as they are (kept in memory once read), gzip
   * (ungzipped only for a client that refuses gzip); 404 when the version is not the current one
   * or has no such chunk
   */
  @Get(':version/chunks/:cx/:cy')
  async chunk(
    @Param('version', ParseIntPipe) version: number,
    @Param('cx', ParseIntPipe) cx: number,
    @Param('cy', ParseIntPipe) cy: number,
    @Headers('accept-encoding') acceptEncoding: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const bytes = await this.assets.chunk(version, cx, cy);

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
   * preview
   *
   * Args:    version: the board's version; response: sent here
   * Returns: 200 with the preview atlas's PNG (kept in memory once read); 404 when the version is
   * not the current one
   */
  @Get(':version/preview.png')
  async preview(
    @Param('version', ParseIntPipe) version: number,
    @Res() response: Response,
  ): Promise<void> {
    const png = await this.assets.preview(version);

    if (!png) {
      throw new NotFoundException('Not the board’s current version.');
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
