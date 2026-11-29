import type { WorkArt } from '@/content/home'
import { markCounterPath, markLean, markPath, markSize } from '@/lib/mark'

/**
 * Stand-in artwork for projects that have no images yet. Each one is
 * composed from the logo's own shapes, in layers at different depths.
 * It is kept as plain data because it is drawn twice: as an SVG on the
 * tiles under the featured work, and painted on to the sheets that fly
 * through the tunnel.
 */

/** The size every composition is drawn to. */
export const ART = { width: 400, height: 320 } as const

export type ArtShape = {
  /** SVG path data. */
  d: string
  /** Where the path's own origin goes, and how many times its natural size it is drawn. */
  x?: number
  y?: number
  scale?: number
  /** Filled solid. Otherwise only its outline is drawn. */
  filled?: boolean
}

export type ArtLayer = {
  /** How far the layer shifts as the pointer crosses a tile. */
  depth: number
  shapes: ArtShape[]
}

/** The mark placed by its centre, at a multiple of its natural size. */
const mark = (x: number, y: number, scale: number, filled = false): ArtShape => ({
  d: markPath,
  x: x - (markSize.width * scale) / 2,
  y: y - (markSize.height * scale) / 2,
  scale,
  filled,
})

/** A bar with the same lean as the mark's upright edges. */
function slab(x: number, y: number, width: number, height: number, filled = false): ArtShape {
  const lean = height * markLean
  return { d: `M${x + lean} ${y}h${width}l${-lean} ${height}h${-width}z`, filled }
}

/** The opening in the mark's bowl, in rows, with one place left empty. */
const offcuts = [0, 1, 2, 3].flatMap((column) =>
  [0, 1].flatMap((row): ArtShape[] =>
    column === 2 && row === 0
      ? []
      : [{ d: markCounterPath, x: -28 + column * 104, y: -150 + row * 128 }],
  ),
)

export const compositions: Record<WorkArt, ArtLayer[]> = {
  mark: [
    { depth: 8, shapes: [mark(334, 178, 1.72)] },
    { depth: 20, shapes: [mark(118, 190, 0.6, true)] },
  ],

  slabs: [
    { depth: 6, shapes: [slab(44, 40, 250, 54), slab(74, 226, 250, 54)] },
    { depth: 14, shapes: [slab(96, 102, 250, 54, true)] },
    { depth: 24, shapes: [slab(22, 164, 250, 54)] },
  ],

  offcuts: [
    { depth: 7, shapes: offcuts },
    { depth: 22, shapes: [{ d: markCounterPath, x: 180, y: -150, filled: true }] },
  ],

  echo: [
    { depth: 5, shapes: [mark(200, 160, 1.5)] },
    { depth: 11, shapes: [mark(200, 160, 1.12)] },
    { depth: 17, shapes: [mark(200, 160, 0.78)] },
    { depth: 25, shapes: [mark(200, 160, 0.46, true)] },
  ],
}
