// When the board is gzipped: Accept-Encoding read as HTTP says, a q of 0 refusing a coding.
import { acceptsGzip } from '../../src/board/board.controller.js';

describe('acceptsGzip', () => {
  it.each([
    ['gzip', true],
    ['gzip, deflate, br', true],
    ['br;q=1.0, GZIP;q=0.5', true],
    ['*', true],
    ['deflate, br', false],
    ['gzip;q=0', false],
    ['gzip; q=0.000', false],
    ['identity', false],
    ['', false],
    [undefined, false],
  ])('%s gives %s', (header, expected) => {
    expect(acceptsGzip(header)).toBe(expected);
  });
});
