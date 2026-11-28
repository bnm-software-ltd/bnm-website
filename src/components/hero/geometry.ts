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
  /** Steps in the rounded edge. More steps give a smoother highlight. */
  edgeSteps?: number
  holes?: Point[][]
  centre?: boolean
}

/** A flat outline given thickness, with softened corners and edges. */
function solid(
  outline: Point[],
  { depth, radius, bevel, edgeSteps = 3, holes = [], centre = true }: SolidOptions,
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
    bevelSegments: edgeSteps,
    curveSegments: 8,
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
export const markHulls = [hull(markStem, 3), hull(markBowl, 3), hull(markNotch, 3)]

/** A parallelogram with the same lean as the mark's upright edges. */
const leaning = (width: number, height: number): Point[] => [
  [height * markLean, height],
  [width + height * markLean, height],
  [width, 0],
  [0, 0],
]

// Wide rounded edges, so the polished pieces have somewhere to catch the light.
const piece = (outline: Point[], depth: number, radius = 0.1) =>
  solid(outline, { depth, radius, bevel: 0.075, edgeSteps: 5 })

export const pieceGeometries = {
  slab: piece(leaning(1.7, 1), 0.95),
  block: piece(leaning(0.98, 0.98), 1.05),
  tile: piece(leaning(1.45, 1.45), 0.5),
  // A short length of the same leaning section, long from front to back.
  post: piece(leaning(0.7, 0.7), 1.5),
  // The counter of the mark, as the solid piece that was cut out of it.
  offcut: piece(
    markCounter.map(place).map(([x, y]): Point => [x * 1.8, y * 1.8]),
    0.8,
    0.05,
  ),
  // The corner taken off by the chamfer.
  wedge: piece(
    [
      [0, 0],
      [1.35, 0],
      [0.37, 1.35],
    ],
    0.9,
  ),
} as const

export type PieceShape = keyof typeof pieceGeometries

/** How a piece is finished: flat and chalky, or polished enough to mirror the room. */
export type PieceFinish = 'matteLight' | 'matteDark' | 'chrome' | 'darkChrome' | 'gloss'

export type PieceSpec = {
  shape: PieceShape
  finish: PieceFinish
  scale: number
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
  'tile',
  'post',
  'block',
  'slab',
  'offcut',
  'block',
  'wedge',
  'slab',
  'tile',
  'block',
  'post',
  'slab',
  'block',
  'tile',
  'offcut',
  'slab',
  'block',
  'wedge',
  'slab',
  'post',
  'block',
  'tile',
  'slab',
  'block',
  'wedge',
  'block',
  'offcut',
  'slab',
  'block',
  'post',
  'tile',
  'block',
  'slab',
  'wedge',
  'block',
  'slab',
  'tile',
  'block',
]

// Dealt out by hand so neighbours differ. About two in three are polished
// and only a few are pale, which leaves the mark the brightest thing in view.
const finishes: PieceFinish[] = [
  'darkChrome',
  'matteDark',
  'gloss',
  'matteLight',
  'chrome',
  'matteDark',
  'darkChrome',
  'gloss',
  'matteDark',
  'chrome',
  'matteDark',
  'darkChrome',
  'gloss',
  'matteDark',
  'matteLight',
  'darkChrome',
  'matteDark',
  'gloss',
  'chrome',
  'matteDark',
  'darkChrome',
  'matteDark',
  'gloss',
  'matteDark',
  'chrome',
  'darkChrome',
  'matteLight',
  'gloss',
  'matteDark',
  'darkChrome',
  'chrome',
  'matteDark',
  'gloss',
  'darkChrome',
  'matteDark',
  'matteDark',
  'matteLight',
  'gloss',
  'darkChrome',
  'chrome',
]

/** The most pieces the scene will ever hold. Smaller screens take the first few. */
export const PIECES_MAX = order.length

/**
 * Every piece, in order. Each starts scattered well out of frame, at an
 * angle that does not depend on how many are in play, so a resize only
 * adds or removes pieces at the end.
 */
export const pieceSpecs: PieceSpec[] = (() => {
  const random = seeded(11)
  const turn = Math.PI * 2
  const golden = turn * 0.381966

  return order.map((shape, index) => {
    const angle = index * golden + random() * 0.4
    const distance = 13 + random() * 6

    return {
      shape,
      finish: finishes[index]!,
      scale: 0.78 + random() * 0.5,
      position: [Math.cos(angle) * distance, Math.sin(angle) * distance, (random() - 0.5) * 2],
      rotation: [random() * turn, random() * turn, random() * turn],
    }
  })
})()
