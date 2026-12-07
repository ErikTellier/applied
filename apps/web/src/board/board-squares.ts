// The squares drawn by instancing (docs/specs/engine-optimisation.md, Front): one quad, drawn once
// a square by the GPU, the square's place, side and colour read from its chunk's buffer. A chunk
// is one Mesh and one draw call; its buffer reaches the GPU once, when it arrives; no JavaScript
// runs a square, ever. A square smaller than a pixel is drawn on one pixel, as transparent as the
// share of it it covers, so the board keeps the look of its preview tiles when it switches.
import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader } from 'pixi.js';
import { INSTANCE_BYTES } from './gpu-layout.js';

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The instance's colour, after its x, y and size (3 float32)
const COLOR_OFFSET = 12;

// The vertex shader. The mesh's transform holds the view: the chunk's origin moved and scaled
// (worked out in JavaScript's doubles, so it stays small and precise), the instances being
// relative to that origin
const VERTEX = `
in vec2 aPosition;
in vec3 aInstance;
in vec4 aColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

out vec4 vColor;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  // Screen pixels per board unit
  float scale = length(model[0].xy);
  float sidePixels = aInstance.z * scale;
  // Never less than a pixel, centred on the square
  float side = max(sidePixels, 1.0) / scale;
  vec2 corner = aInstance.xy + (aInstance.z - side) * 0.5 + aPosition * side;
  gl_Position = vec4((uProjectionMatrix * model * vec3(corner, 1.0)).xy, 0.0, 1.0);
  // The share of the pixel the square covers; premultiplied, as PixiJS blends
  float alpha = min(sidePixels * sidePixels, 1.0);
  vColor = vec4(aColor.rgb * alpha, alpha);
}
`;

const FRAGMENT = `
in vec4 vColor;

out vec4 finalColor;

void main() {
  finalColor = vColor;
}
`;

/**
 * SquaresKit
 *
 * Usage:  what every chunk's mesh shares: the shader, and the quad's buffers.
 */
export interface SquaresKit {
  shader: Shader;
  corners: Buffer;
  triangles: Buffer;
}

/**
 * createSquaresKit
 *
 * Returns: the shader and the quad, built once for the whole board
 */
export function createSquaresKit(): SquaresKit {
  return {
    shader: new Shader({ glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }) }),
    corners: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
    triangles: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
  };
}

/**
 * createChunkMesh
 *
 * Args:    kit: the shared shader and quad; instances: a chunk in the GPU layout
 * Returns: the chunk's mesh: one instanced draw of all its squares, in their order; its position
 * and scale are the view's, set before each frame
 */
export function createChunkMesh(kit: SquaresKit, instances: ArrayBuffer): Mesh<Geometry, Shader> {
  // Written once: a static buffer, the driver told so
  const buffer = new Buffer({
    data: new Float32Array(instances),
    usage: BufferUsage.VERTEX | BufferUsage.STATIC,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer: kit.corners, format: 'float32x2' },
      aInstance: {
        buffer,
        format: 'float32x3',
        stride: INSTANCE_BYTES,
        offset: 0,
        instance: true,
      },
      aColor: {
        buffer,
        format: 'unorm8x4',
        stride: INSTANCE_BYTES,
        offset: COLOR_OFFSET,
        instance: true,
      },
    },
    indexBuffer: kit.triangles,
    instanceCount: instances.byteLength / INSTANCE_BYTES,
  });

  return new Mesh({ geometry, shader: kit.shader });
}
