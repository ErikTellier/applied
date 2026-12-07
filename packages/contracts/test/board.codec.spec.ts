// The board's binary format (criterion 5 of docs/specs/whiteboard-engine.md): what is encoded
// is decoded the same, and a buffer that is not a board of this version is refused.
import {
  allocate,
  BOARD_VERSION,
  decode,
  encode,
  HEADER_BYTES,
  SQUARE_BYTES,
  type Squares,
} from '../src/board.codec.js';

// Three squares, values float32 represents exactly
function threeSquares(): Squares {
  return {
    x: Float32Array.of(0, -1250.5, 3.25),
    y: Float32Array.of(10, 20.75, -4096),
    size: Float32Array.of(10, 40, 25.5),
    color: Uint32Array.of(0x000000, 0xff8800, 0xffffff),
  };
}

// A valid board whose header is then changed by `change`
function corrupted(change: (header: DataView) => void): ArrayBuffer {
  const buffer = encode(threeSquares());
  change(new DataView(buffer));
  return buffer;
}

describe('board codec', () => {
  it('runs on a little-endian platform, the byte order of the columns', () => {
    expect(new Uint8Array(Uint32Array.of(1).buffer)[0]).toBe(1);
  });

  it('decodes what it encodes', () => {
    const squares = threeSquares();

    const decoded = decode(encode(squares));

    expect(decoded.x).toEqual(squares.x);
    expect(decoded.y).toEqual(squares.y);
    expect(decoded.size).toEqual(squares.size);
    expect(decoded.color).toEqual(squares.color);
  });

  it('writes the header in little-endian: SQRS, the version, the count', () => {
    const buffer = encode(threeSquares());
    const header = new DataView(buffer);

    expect(new TextDecoder().decode(new Uint8Array(buffer, 0, 4))).toBe('SQRS');
    expect(header.getUint32(4, true)).toBe(BOARD_VERSION);
    expect(header.getUint32(8, true)).toBe(3);
    expect(buffer.byteLength).toBe(HEADER_BYTES + 3 * SQUARE_BYTES);
  });

  it('lays the columns one after the other: all x, all y, all sizes, all colours', () => {
    const view = new DataView(encode(threeSquares()));

    expect(view.getFloat32(HEADER_BYTES + 4, true)).toBe(-1250.5);
    expect(view.getFloat32(HEADER_BYTES + 3 * 4 + 8, true)).toBe(-4096);
    expect(view.getFloat32(HEADER_BYTES + 6 * 4, true)).toBe(10);
    expect(view.getUint32(HEADER_BYTES + 9 * 4 + 4, true)).toBe(0xff8800);
  });

  it('encodes and decodes an empty board', () => {
    const buffer = encode(allocate(0).squares);

    expect(buffer.byteLength).toBe(HEADER_BYTES);
    expect(decode(buffer).x).toHaveLength(0);
  });

  it('decodes without copying: the columns are views on the buffer', () => {
    const buffer = encode(threeSquares());

    expect(decode(buffer).color.buffer).toBe(buffer);
  });

  it('lets a writer fill an allocated board in place', () => {
    const board = allocate(2);
    board.squares.x.set([1, 2]);
    board.squares.color.set([0x112233, 0x445566]);

    const decoded = decode(board.buffer);

    expect(decoded.x).toEqual(Float32Array.of(1, 2));
    expect(decoded.y).toEqual(Float32Array.of(0, 0));
    expect(decoded.color).toEqual(Uint32Array.of(0x112233, 0x445566));
  });

  it.each([-1, 1.5, Number.NaN, 2 ** 32])('refuses to allocate %s squares', (count) => {
    expect(() => allocate(count)).toThrow(RangeError);
  });

  it('refuses to encode columns of different lengths', () => {
    const squares = { ...threeSquares(), size: Float32Array.of(10, 40) };

    expect(() => encode(squares)).toThrow('differ in length');
  });

  it('refuses a buffer shorter than the header', () => {
    expect(() => decode(new ArrayBuffer(HEADER_BYTES - 1))).toThrow('at least 12 bytes');
  });

  it('refuses a wrong magic', () => {
    const buffer = corrupted((header) => {
      header.setUint8(3, 'T'.charCodeAt(0));
    });

    expect(() => decode(buffer)).toThrow('Not a board');
  });

  it('refuses an unknown version', () => {
    const buffer = corrupted((header) => {
      header.setUint32(4, BOARD_VERSION + 1, true);
    });

    expect(() => decode(buffer)).toThrow('Unknown board version: 2');
  });

  it('refuses a length that does not match the count', () => {
    const buffer = corrupted((header) => {
      header.setUint32(8, 4, true);
    });

    expect(() => decode(buffer)).toThrow('4 squares holds 76 bytes, not 60');
  });
});
