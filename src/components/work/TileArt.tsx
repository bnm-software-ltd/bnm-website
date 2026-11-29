import type { WorkArt } from '@/content/home'

import { ART, compositions, type ArtShape } from './compositions'
import styles from './Work.module.css'

/**
 * The stand-in artwork as an SVG. The layers sit at different depths and
 * drift apart as the pointer moves across the tile.
 */

const outline = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  vectorEffect: 'non-scaling-stroke',
} as const

function placed({ x, y, scale }: ArtShape) {
  if (x === undefined && y === undefined && scale === undefined) return undefined
  return `translate(${x ?? 0} ${y ?? 0}) scale(${scale ?? 1})`
}

export function TileArt({ art, className }: { art: WorkArt; className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${ART.width} ${ART.height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {compositions[art].map((layer, index) => (
        <g
          key={index}
          className={styles.layer}
          style={{ '--depth': layer.depth } as React.CSSProperties}
        >
          {layer.shapes.map((shape, at) => (
            <path
              key={at}
              d={shape.d}
              transform={placed(shape)}
              {...(shape.filled ? { fill: 'currentColor' } : outline)}
            />
          ))}
        </g>
      ))}
    </svg>
  )
}
