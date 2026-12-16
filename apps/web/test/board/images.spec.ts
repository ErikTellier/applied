// Pictures added to the board (docs/specs/images.md, Tests: "placement (size, proportions,
// rows)"): which files are pictures, the size a picture lands at, where several land, the size
// "Original proportions" gives, and the grey box of a picture the server lacks.
import { describe, expect, it } from 'vitest';
import {
  MAX_BRICK_SIDE,
  MAX_USUAL_SIDE,
  MIN_BRICK_SIDE,
  SHAPE_IMAGE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import {
  boardSize,
  IMAGE_GAP,
  IMAGE_MAX_WIDTH,
  imageBrick,
  isImageFile,
  placeImages,
  proportioned,
  unavailableImage,
} from '../../src/board/images.js';

const HASH = 'a'.repeat(64);

describe('isImageFile', () => {
  it('takes the five types the server decodes, and refuses the others', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']) {
      expect(isImageFile({ type, name: 'x' })).toBe(true);
    }

    expect(isImageFile({ type: 'text/plain', name: 'notes.png' })).toBe(false);
    expect(isImageFile({ type: 'image/tiff', name: 'scan.tif' })).toBe(false);
  });

  it('reads the name when the system gave no type', () => {
    expect(isImageFile({ type: '', name: 'Photo.JPG' })).toBe(true);
    expect(isImageFile({ type: '', name: 'notes.txt' })).toBe(false);
  });
});

describe('boardSize', () => {
  it('keeps a picture at its own size, a unit a pixel', () => {
    expect(boardSize(600, 400)).toEqual({ width: 600, height: 400 });
  });

  it('brings a wide picture to IMAGE_MAX_WIDTH, its proportions kept', () => {
    expect(boardSize(3840, 2160)).toEqual({ width: IMAGE_MAX_WIDTH, height: 450 });
  });

  it('brings a tall picture within MAX_USUAL_SIDE', () => {
    const size = boardSize(500, 5000);
    expect(size.height).toBe(MAX_USUAL_SIDE);
    expect(size.width).toBe(Math.round((500 * MAX_USUAL_SIDE) / 5000));
  });

  it('grows a tiny icon to MIN_BRICK_SIDE on its short side', () => {
    expect(boardSize(16, 16)).toEqual({ width: MIN_BRICK_SIDE, height: MIN_BRICK_SIDE });
    expect(boardSize(20, 10)).toEqual({ width: 2 * MIN_BRICK_SIDE, height: MIN_BRICK_SIDE });
  });
});

describe('placeImages', () => {
  it('centres one picture on the point', () => {
    expect(placeImages([{ width: 600, height: 400 }], { x: 1000, y: 500 })).toEqual([
      { x: 700, y: 300 },
    ]);
  });

  it('puts several in a row IMAGE_GAP apart, the row centred on the point', () => {
    const corners = placeImages(
      [
        { width: 200, height: 100 },
        { width: 100, height: 300 },
        { width: 300, height: 200 },
      ],
      { x: 0, y: 0 },
    );
    const total = 200 + 100 + 300 + 2 * IMAGE_GAP;

    expect(corners).toEqual([
      { x: -total / 2, y: -50 },
      { x: -total / 2 + 200 + IMAGE_GAP, y: -150 },
      { x: -total / 2 + 300 + 2 * IMAGE_GAP, y: -100 },
    ]);
  });
});

describe('proportioned', () => {
  it("gives the file's proportions at the picture's width", () => {
    expect(proportioned(300, 1200, 800)).toEqual({ width: 300, height: 200 });
  });

  it('follows the height when the width would make it pass the limit', () => {
    expect(proportioned(5000, 100, 1000)).toEqual({
      width: Math.round(MAX_BRICK_SIDE / 10),
      height: MAX_BRICK_SIDE,
    });
  });
});

describe('imageBrick and unavailableImage', () => {
  it('makes a picture with no text, no fill and no border, on top', () => {
    const brick = imageBrick(HASH, { x: 10, y: 20 }, { width: 300, height: 200 });

    expect(brick).toMatchObject({
      shape: SHAPE_IMAGE,
      image: HASH,
      x: 10,
      y: 20,
      width: 300,
      height: 200,
      text: '',
      fill: 0,
      border: 0,
    });
  });

  it('turns a picture the server lacks into a grey box saying so, in its place', () => {
    const box = unavailableImage(imageBrick(HASH, { x: 10, y: 20 }, { width: 300, height: 200 }));

    expect(box).toMatchObject({
      shape: SHAPE_RECTANGLE,
      image: '',
      text: 'Image unavailable',
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
    expect(box.fill).toBeGreaterThan(0);
  });

  it('leaves a box filled with one its own colour and text (docs/specs/shadow-and-image-fill.md)', () => {
    const filled = {
      ...imageBrick(HASH, { x: 10, y: 20 }, { width: 300, height: 200 }),
      shape: SHAPE_RECTANGLE,
      fill: 3,
      text: 'Card',
      imageFit: 1,
    };

    expect(unavailableImage(filled)).toEqual({ ...filled, image: '', imageFit: 0 });
  });
});
