import type { WorkArt } from '@/content/home'
import { markCounterPath, markLean, markOuterPath, markPath, markSize } from '@/lib/mark'

import styles from './Work.module.css'

/**
 * Stand-in artwork for projects that have no images yet. Each one is
 * composed from the logo's own shapes. The layers sit at different
 * depths and drift apart as the pointer moves across the tile.
 */

const WIDTH = 400
const HEIGHT = 320

type LayerProps = {
  depth: number
  children: React.ReactNode
}

function Layer({ depth, children }: LayerProps) {
  return (
    <g className={styles.layer} style={{ '--depth': depth } as React.CSSProperties}>
      {children}
    </g>
  )
}

/** The mark placed by its centre, at a multiple of its natural size. */
function at(x: number, y: number, scale: number) {
  const dx = x - (markSize.width * scale) / 2
  const dy = y - (markSize.height * scale) / 2
  return `translate(${dx} ${dy}) scale(${scale})`
}

function slab(x: number, y: number, width: number, height: number) {
  const lean = height * markLean
  return `M${x + lean} ${y}h${width}l${-lean} ${height}h${-width}z`
}

const outline = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  vectorEffect: 'non-scaling-stroke',
} as const

function Composition({ art }: { art: WorkArt }) {
  switch (art) {
    case 'mark':
      return (
        <>
          <Layer depth={8}>
            <path d={markOuterPath} transform={at(334, 178, 1.72)} {...outline} />
          </Layer>
          <Layer depth={20}>
            <path
              d={markPath}
              transform={at(118, 190, 0.6)}
              fill="currentColor"
              fillRule="evenodd"
            />
          </Layer>
        </>
      )

    case 'slabs':
      return (
        <>
          <Layer depth={6}>
            <path d={slab(44, 40, 250, 54)} {...outline} />
            <path d={slab(74, 226, 250, 54)} {...outline} />
          </Layer>
          <Layer depth={14}>
            <path d={slab(96, 102, 250, 54)} fill="currentColor" />
          </Layer>
          <Layer depth={24}>
            <path d={slab(22, 164, 250, 54)} {...outline} />
          </Layer>
        </>
      )

    case 'offcuts':
      return (
        <>
          <Layer depth={7}>
            {[0, 1, 2, 3].flatMap((column) =>
              [0, 1].map((row) =>
                column === 2 && row === 0 ? null : (
                  <path
                    key={`${column}-${row}`}
                    d={markCounterPath}
                    transform={`translate(${-28 + column * 104} ${-150 + row * 128})`}
                    {...outline}
                  />
                ),
              ),
            )}
          </Layer>
          <Layer depth={22}>
            <path d={markCounterPath} transform="translate(180 -150)" fill="currentColor" />
          </Layer>
        </>
      )

    case 'echo':
      return (
        <>
          <Layer depth={5}>
            <path d={markOuterPath} transform={at(200, 160, 1.5)} {...outline} />
          </Layer>
          <Layer depth={11}>
            <path d={markOuterPath} transform={at(200, 160, 1.12)} {...outline} />
          </Layer>
          <Layer depth={17}>
            <path d={markOuterPath} transform={at(200, 160, 0.78)} {...outline} />
          </Layer>
          <Layer depth={25}>
            <path d={markOuterPath} transform={at(200, 160, 0.46)} fill="currentColor" />
          </Layer>
        </>
      )
  }
}

export function TileArt({ art, className }: { art: WorkArt; className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <Composition art={art} />
    </svg>
  )
}
