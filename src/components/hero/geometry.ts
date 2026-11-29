import {
  Euler,
  ExtrudeGeometry,
  Path,
  Shape,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import {
  markBowl,
  markCounter,
  markLean,
  markNotch,
  markOutline,
  markSize,
  markStem,
  roundCorners,
  type Point,
  type Segment,
} from '@/lib/mark'

/**
 * The shapes in the scene: the mark itself and the loose pieces round it.
 * Half the pieces are cut from the logo, the shapes you would have left
 * over after cutting it out of a sheet. The other half are rounded, because
 * a curved surface mirrors the whole room where a flat one shows a single
 * tone.
 */

/** Height of the mark in scene units. */
export const MARK_HEIGHT = 2.75
export const MARK_DEPTH = 1

/**
 * How the mark hangs at rest, in radians. Its face is turned a little up
 * and to the left, which brings its right-hand and bottom edges into view.
 */
export const MARK_TILT = { x: -0.27, y: -0.42 } as const

const unit = MARK_HEIGHT / markSize.height

/**
 * An extruded shape comes out faceted. This shades any edge gentler than
 * the angle below as a curve, which is what turns the stepped rims and
 * corners into smooth ones, and leaves the true edges sharp.
 */
const smooth = (geometry: BufferGeometry) => toCreasedNormals(geometry, Math.PI / 5)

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
  centre?: boolean
}

/** A flat outline given thickness, with softened corners and edges. */
function solid(
  outline: Point[],
  { depth, radius, bevel, edgeSteps = 3, centre = true }: SolidOptions,
) {
  const shape = trace(new Shape(), roundCorners(outline, radius))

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

  return smooth(geometry)
}

export const markGeometry = solid(markOutline.map(place), {
  depth: MARK_DEPTH,
  radius: 3 * unit,
  bevel: 0.045,
  edgeSteps: 4,
  centre: false,
})

const tilt = new Euler(MARK_TILT.x, MARK_TILT.y, 0)
const corner = new Vector3()

/**
 * A convex part of the mark as the camera sees it once tilted, front face
 * and back, pushed out a long way towards the camera and away from it.
 */
function keepOut(outline: readonly Point[], reach: number) {
  const points: number[] = []
  for (const [x, y] of outline.map(place)) {
    for (const z of [MARK_DEPTH / 2, -MARK_DEPTH / 2]) {
      corner.set(x, y, z).applyEuler(tilt)
      points.push(corner.x, corner.y, reach, corner.x, corner.y, -reach)
    }
  }
  return new Float32Array(points)
}

/**
 * The mark's collision shape is its outline as seen from the front, made
 * far deeper than the mark is. The pieces gather round it and can never
 * drift across its face.
 */
export const markHulls = [keepOut(markStem, 4), keepOut(markBowl, 4), keepOut(markNotch, 4)]

/** A parallelogram with the same lean as the mark's upright edges. */
const leaning = (width: number, height: number): Point[] => [
  [height * markLean, height],
  [width + height * markLean, height],
  [width, 0],
  [0, 0],
]

// Wide rounded edges, so the polished pieces have somewhere to catch the light.
const cut = (outline: Point[], depth: number, radius = 0.16) =>
  solid(outline, { depth, radius, bevel: 0.12, edgeSteps: 6 })

/** A thick disc with a rounded rim. */
function disc(radius: number, depth: number, rim: number) {
  const shape = new Shape().absarc(0, 0, radius, 0, Math.PI * 2, false)
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - rim * 2,
    bevelEnabled: true,
    bevelThickness: rim,
    bevelSize: rim,
    bevelOffset: -rim,
    bevelSegments: 10,
    curveSegments: 48,
  })
  return smooth(geometry.center())
}

/** What physics treats a piece as. Simple solids are far cheaper than a hull. */
export type PieceBounds =
  | { kind: 'hull' }
  /** A cylinder whose axis runs front to back. */
  | { kind: 'cylinder'; halfDepth: number; radius: number }

type Piece = { geometry: BufferGeometry; bounds: PieceBounds }

const hull = (geometry: BufferGeometry): Piece => ({ geometry, bounds: { kind: 'hull' } })

export const pieces = {
  // Cut from the logo.
  slab: hull(cut(leaning(2.5, 1.5), 1.4)),
  block: hull(cut(leaning(1.5, 1.5), 1.55)),
  tile: hull(cut(leaning(2.1, 2.1), 0.75)),
  // A short length of the same leaning section, long from front to back.
  post: hull(cut(leaning(1, 1), 2.2)),
  // The counter of the mark, as the solid piece that was cut out of it.
  offcut: hull(
    cut(
      markCounter.map(place).map(([x, y]): Point => [x * 2.6, y * 2.6]),
      1.1,
      0.07,
    ),
  ),
  // The corner taken off by the chamfer.
  wedge: hull(
    cut(
      [
        [0, 0],
        [2, 0],
        [0.55, 2],
      ],
      1.3,
    ),
  ),

  // Round.
  // A block of the same leaning section with every edge worn right down.
  pebble: hull(solid(leaning(1.6, 1.6), { depth: 1.6, radius: 0.52, bevel: 0.52, edgeSteps: 12 })),
  // A long bar of it, worn the same way. End on, it is a soft square, not a circle.
  baton: hull(solid(leaning(0.98, 2.9), { depth: 0.98, radius: 0.4, bevel: 0.4, edgeSteps: 10 })),
  ring: {
    geometry: new TorusGeometry(1.05, 0.45, 32, 96),
    bounds: { kind: 'cylinder', halfDepth: 0.45, radius: 1.5 },
  },
  puck: {
    geometry: disc(1.15, 1, 0.3),
    bounds: { kind: 'cylinder', halfDepth: 0.5, radius: 1.15 },
  },
} satisfies Record<string, Piece>

export type PieceShape = keyof typeof pieces

/**
 * A sheet for showing a piece of work on, in scene units. It has the
 * logo's two cut corners, top left and bottom right, as the tiles under
 * the featured work do.
 */
export const SHEET = { width: 2.4, height: 1.5, depth: 0.2, corner: 0.17 } as const

export const sheetGeometry = solid(
  [
    [SHEET.corner, SHEET.height],
    [SHEET.width, SHEET.height],
    [SHEET.width, SHEET.corner],
    [SHEET.width - SHEET.corner, 0],
    [0, 0],
    [0, SHEET.height - SHEET.corner],
  ],
  { depth: SHEET.depth, radius: 0.03, bevel: 0.035, edgeSteps: 4 },
)

/** How a piece is finished: flat and chalky, a soft sheen, or polished enough to mirror the room. */
export type PieceFinish =
  'matteLight' | 'matteDark' | 'chrome' | 'satin' | 'gloss' | 'glossSoft' | 'glossSofter'

/**
 * The lacquer mix, dealt so the duller pieces are spread through the
 * pile: twelve in twenty fully polished, five a little duller, three
 * duller again.
 */
export const lacquers: PieceFinish[] = [
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'glossSofter',
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'gloss',
  'glossSofter',
  'gloss',
  'glossSoft',
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'glossSofter',
  'gloss',
  'glossSoft',
]

export type PieceSpec = {
  shape: PieceShape
  finish: PieceFinish
  scale: number
  position: [number, number, number]
  rotation: [number, number, number]
}

/** A small seeded generator, so the scene opens the same way every time. */
export function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Dealt out by hand: round and cut pieces alternate, neighbours differ in
// finish, and only a few are pale, which leaves the mark the brightest
// thing in view. Smaller screens take the first few, so the mix holds at
// any length.
const dealt: [PieceShape, PieceFinish][] = [
  ['ring', 'chrome'],
  ['slab', 'matteDark'],
  ['pebble', 'gloss'],
  ['block', 'satin'],
  ['baton', 'matteLight'],
  ['tile', 'gloss'],
  ['puck', 'satin'],
  ['wedge', 'matteDark'],
  ['puck', 'chrome'],
  ['offcut', 'matteDark'],
  ['baton', 'gloss'],
  ['block', 'matteLight'],
  ['ring', 'satin'],
  ['slab', 'chrome'],
  ['puck', 'matteDark'],
  ['post', 'gloss'],
  ['pebble', 'satin'],
  ['tile', 'matteDark'],
  ['baton', 'chrome'],
  ['block', 'gloss'],
  ['ring', 'gloss'],
  ['wedge', 'satin'],
  ['puck', 'chrome'],
  ['slab', 'matteDark'],
  ['ring', 'matteLight'],
  ['offcut', 'satin'],
  ['baton', 'matteDark'],
  ['block', 'chrome'],
  ['puck', 'gloss'],
  ['tile', 'matteLight'],
  ['pebble', 'gloss'],
  ['slab', 'satin'],
  ['ring', 'matteDark'],
  ['wedge', 'chrome'],
  ['baton', 'satin'],
  ['block', 'matteDark'],
  ['baton', 'chrome'],
  ['tile', 'gloss'],
  ['puck', 'matteDark'],
  ['slab', 'gloss'],
  ['ring', 'chrome'],
  ['block', 'satin'],
  ['pebble', 'matteDark'],
  ['offcut', 'gloss'],
  ['baton', 'matteLight'],
  ['wedge', 'matteDark'],
]

/** The most pieces the scene uses when left to decide for itself. */
export const PIECES_MAX = dealt.length

/** The most it can be asked for. Past the dealt set, the same deal goes round again. */
export const PIECES_LIMIT = 64

/**
 * Every piece, in order. Each starts scattered well out of frame, at an
 * angle that does not depend on how many are in play, so a resize only
 * adds or removes pieces at the end.
 */
export const pieceSpecs: PieceSpec[] = (() => {
  const random = seeded(11)
  const turn = Math.PI * 2
  const golden = turn * 0.381966

  return Array.from({ length: PIECES_LIMIT }, (_, index) => {
    const [shape, finish] = dealt[index % dealt.length]!
    const angle = index * golden + random() * 0.4
    const distance = 16 + random() * 7

    return {
      shape,
      finish,
      scale: 0.7 + random() * 0.34,
      position: [Math.cos(angle) * distance, Math.sin(angle) * distance, (random() - 0.5) * 3],
      rotation: [random() * turn, random() * turn, random() * turn],
    }
  })
})()
