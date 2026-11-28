import { ImageResponse } from 'next/og'

import { loadDisplayFont } from '@/lib/display-font'
import { markPath, markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'
import { site } from '@/lib/site'

/**
 * Images drawn from the config at build time, so a rename regenerates
 * them. They are served from routes with a .png in the path
 * (see src/app/mark.png and friends) because a static host works out the
 * content type from the file extension.
 */

export const markSizes = { icon: 64, apple: 180 } as const
export const shareSize = { width: 1200, height: 630 } as const
export const shareAlt = `${site.name}. ${site.tagline}`

function MarkImage({ height }: { height: number }) {
  return (
    <svg
      width={(height * markSize.width) / markSize.height}
      height={height}
      viewBox={`0 0 ${markSize.width} ${markSize.height}`}
    >
      <path d={markPath} fill={palette.fore} fillRule="evenodd" />
    </svg>
  )
}

/** The favicon and home-screen icon: the mark on charcoal. */
export async function renderMark(size: number) {
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        background: palette.ground,
      }}
    >
      <MarkImage height={size * 0.68} />
    </div>,
    { width: size, height: size },
  )
}

/** The image shown when a link to the site is shared. */
export async function renderShareImage() {
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        padding: 64,
        background: palette.ground,
        color: palette.fore,
        fontFamily: 'Display',
      }}
    >
      <div style={{ display: 'flex', fontSize: 34 }}>{site.name}</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 56 }}>
        <MarkImage height={250} />
        <div style={{ display: 'flex', maxWidth: 760, fontSize: 92, lineHeight: 1 }}>
          {site.tagline}
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 34, color: palette.dim }}>{site.domain}</div>
    </div>,
    { ...shareSize, fonts: [await loadDisplayFont()] },
  )
}
