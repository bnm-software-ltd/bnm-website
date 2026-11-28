import { ExtrudeGeometry, Path, Shape } from 'three'

import {
  markBowl,
  markCounter,
  markLean,
  markNotch,
  markOuter,
  markSize,
  markStem,
  roundCorners,
  type Point,
  type Segment,
} from '@/lib/mark'

/**
 * Everything in the scene is cut from the logo: the mark itself, and the
 * loose pieces, which are the shapes you would have left over after
 * cutting it out of a sheet.
 */

/** Height of the mark in scene units. Everything else is sized against it. */
export const MARK_HEIGHT = 3.2
export const MARK_DEPTH = 0.8

const unit = MARK_HEIGHT / markSize.height

/** Logo units (y down, origin top left) to scene units (y up, centred). */
const place = ([x, y]: Point): Point => [
  (x - markSize.width / 2) * unit,
  (markSize.height / 2 - y) * unit,
]

function trace<T extends Path>(path: T, segments: Segment[]): T {
  for (const segment of segments) {
    const [x, y] = segment.to
    if (segment.kind === 'move') path.moveTo(x, y)
    else if (segment.kind === 'line') path.lineTo(x, y)
    else path.quadraticCurveTo(segment.control[0], segment.control[1], x, y)
  }
  path.closePath()
  return path
}

type SolidOptions = {
  depth: number
  radius: number
  bevel: number
  holes?: Point[][]
  centre?: boolean
}

/** A flat outline given thickness, with softened corners and edges. */
function solid(
  outline: Point[],
  { depth, radius, bevel, holes = [], centre = true }: SolidOptions,
) {
  const shape = trace(new Shape(), roundCorners(outline, radius))
  for (const hole of holes) {
    shape.holes.push(trace(new Path(), roundCorners(hole, radius * 0.8)))
  }

  const core = depth - bevel * 2
  const geometry = new ExtrudeGeometry(shape, {
    depth: core,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 6,
  })

  if (centre) geometry.center()
  else geometry.translate(0, 0, -core / 2)

  return geometry
}

export const markGeometry = solid(markOuter.map(place), {
  depth: MARK_DEPTH,
  radius: 3 * unit,
  bevel: 0.05,
  holes: [markCounter.map(place)],
  centre: false,
})

/** Corner points of a convex outline pushed out to both faces of a deep slab. */
function hull(outline: readonly Point[], halfDepth: number) {
  const points: number[] = []
  for (const [x, y] of outline.map(place)) {
    points.push(x, y, halfDepth, x, y, -halfDepth)
  }
  return new Float32Array(points)
}

/**
 * The mark's collision shape is far deeper than the mark looks, so the
 * pieces gather round its outline and never slide across its face.
 */
export const markHulls = [hull(markStem, 2), hull(markBowl, 2), hull(markNotch, 2)]

/** A parallelogram with the same lean as the mark's upright edges. */
const leaning = (width: number, height: number): Point[] => [
  [height * markLean, height],
  [width + height * markLean, height],
  [width, 0],
  [0, 0],
]

const piece = (outline: Point[], depth: number, radius = 0.03) =>
  solid(outline, { depth, radius, bevel: 0.03 })

export const pieceGeometries = {
  slab: piece(leaning(0.84, 0.5), 0.5),
  block: piece(leaning(0.46, 0.46), 0.5),
  tile: piece(leaning(0.66, 0.66), 0.26),
  bar: piece(leaning(0.2, 1.15), 0.2),
  // A short length of the same leaning section, long from front to back.
  post: piece(leaning(0.3, 0.3), 0.95),
  // The counter of the mark, as the solid piece that was cut out of it.
  offcut: piece(
    markCounter.map(place).map(([x, y]): Point => [x * 0.85, y * 0.85]),
    0.4,
    0.02,
  ),
  // The corner taken off by the chamfer.
  wedge: piece(
    [
      [0, 0],
      [0.62, 0],
      [0.17, 0.62],
    ],
    0.42,
  ),
} as const

export type PieceShape = keyof typeof pieceGeometries

export type PieceTone = 'light' | 'dark' | 'darker'

export type PieceSpec = {
  shape: PieceShape
  tone: PieceTone
  position: [number, number, number]
  rotation: [number, number, number]
}

/** A small seeded generator, so the scene opens the same way every time. */
function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const order: PieceShape[] = [
  'slab',
  'block',
  'bar',
  'post',
  'tile',
  'block',
  'offcut',
  'slab',
  'post',
  'block',
  'bar',
  'wedge',
  'slab',
  'tile',
  'block',
  'post',
  'slab',
  'bar',
  'block',
  'offcut',
  'tile',
  'slab',
  'block',
  'post',
  'wedge',
  'block',
  'bar',
  'slab',
  'tile',
  'block',
  'post',
  'slab',
  'offcut',
  'block',
]

/** Where each piece starts: scattered in a wide ring, out of frame. */
export function pieceSpecs(count: number): PieceSpec[] {
  const random = seeded(11)
  const turn = Math.PI * 2

  return order.slice(0, count).map((shape, index) => {
    const angle = (index / count) * turn + random() * 0.5
    const distance = 7.5 + random() * 5

    const pick = random()

    return {
      shape,
      // Mostly dark, so the mark stays the brightest thing in the frame.
      tone: pick < 0.24 ? 'light' : pick < 0.66 ? 'dark' : 'darker',
      position: [Math.cos(angle) * distance, Math.sin(angle) * distance, (random() - 0.5) * 1.2],
      rotation: [random() * turn, random() * turn, random() * turn],
    }
  })
}

export const PIECES_FULL = order.length
export const PIECES_COMPACT = 20
