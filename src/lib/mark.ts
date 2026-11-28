/**
 * The logo mark as plain geometry. The flat SVG, the generated icons and
 * the 3D model are all drawn from these points, so replacing the mark
 * means editing this one file.
 *
 * Units are arbitrary; y runs downwards, as in SVG.
 */

export type Point = readonly [number, number]

export type Segment =
  | { kind: 'move'; to: Point }
  | { kind: 'line'; to: Point }
  | { kind: 'curve'; control: Point; to: Point }

export const markSize = { width: 212.6, height: 248.7 } as const

/** The lean of the mark's upright edges, as run over rise. */
export const markLean = 0.2755

/**
 * The mark as one outline. The opening in the bowl is not a hole: its tail
 * runs clean out through the bottom edge. So the outline comes along the
 * bottom, turns in up one side of the tail, goes round the opening, and
 * comes back out down the other side.
 */
export const markOutline: readonly Point[] = [
  [67, 0.5],
  [58.5, 14.1],
  [0.5, 222.2],
  [22.1, 248.2],
  [156.4, 248.2],
  [126.2, 206],
  [63.5, 206],
  [79.9, 147.5],
  [150.9, 147.5],
  [136.1, 198.8],
  [171.5, 248.2],
  [177.1, 248.2],
  [185.2, 236.5],
  [212.1, 137.5],
  [187.5, 105],
  [106.2, 105],
  [133.6, 0.5],
]

/** What was cut away to make it: the opening in the bowl and its tail, out to the bottom edge. */
export const markCounter: readonly Point[] = [
  [79.9, 147.5],
  [150.9, 147.5],
  [136.1, 198.8],
  [171.5, 248.2],
  [156.4, 248.2],
  [126.2, 206],
  [63.5, 206],
]

/**
 * The outline split into two convex pieces, the stem and the bowl. Physics
 * needs convex shapes; the two together cover the whole mark.
 */
export const markStem: readonly Point[] = [
  [67, 0.5],
  [58.5, 14.1],
  [33.2, 105],
  [106.2, 105],
  [133.6, 0.5],
]

export const markBowl: readonly Point[] = [
  [33.2, 105],
  [187.5, 105],
  [212.1, 137.5],
  [185.2, 236.5],
  [177.1, 248.2],
  [22.1, 248.2],
  [0.5, 222.2],
]

/**
 * The open space beside the stem. It is not part of the mark, but the
 * letter stops reading as a letter if anything fills it, so the scene
 * keeps the loose pieces out of it.
 */
export const markNotch: readonly Point[] = [
  [133.6, 0.5],
  [106.2, 105],
  [187.5, 105],
]

/** Walks a closed polygon, softening each corner by up to `radius`. */
export function roundCorners(points: readonly Point[], radius: number): Segment[] {
  const segments: Segment[] = []
  const count = points.length

  for (let i = 0; i < count; i += 1) {
    const corner = points[i]!
    const before = points[(i + count - 1) % count]!
    const after = points[(i + 1) % count]!

    const entry = towards(corner, before, radius)
    const exit = towards(corner, after, radius)

    segments.push({ kind: i === 0 ? 'move' : 'line', to: entry })
    segments.push({ kind: 'curve', control: corner, to: exit })
  }

  return segments
}

/** A point `distance` along the way from one point to another, at most halfway. */
function towards(from: Point, to: Point, distance: number): Point {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length = Math.hypot(dx, dy)
  const step = Math.min(distance, length / 2) / length

  return [from[0] + dx * step, from[1] + dy * step]
}

const fixed = (value: number) => Number(value.toFixed(2))

/** Segments as the `d` attribute of a closed SVG path. */
export function toPathData(segments: Segment[]): string {
  const parts = segments.map((segment) => {
    const [x, y] = segment.to
    if (segment.kind === 'move') return `M${fixed(x)} ${fixed(y)}`
    if (segment.kind === 'line') return `L${fixed(x)} ${fixed(y)}`
    const [cx, cy] = segment.control
    return `Q${fixed(cx)} ${fixed(cy)} ${fixed(x)} ${fixed(y)}`
  })

  return `${parts.join('')}Z`
}

/** The whole mark, as the `d` of an SVG path. */
export const markPath = toPathData(roundCorners(markOutline, 3))

/** The piece cut away, the same way. */
export const markCounterPath = toPathData(roundCorners(markCounter, 2.5))
