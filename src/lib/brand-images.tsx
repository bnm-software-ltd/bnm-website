import { ImageResponse } from 'next/og'

import { loadDisplayFont } from '@/lib/display-font'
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

/** The favicon and home-screen icon: the short name's first letter. */
export async function renderMark(size: number) {
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        background: palette.ink,
        color: palette.paper,
        fontFamily: 'Display',
        fontSize: size * 0.8,
        lineHeight: 1,
        paddingBottom: size * 0.09,
      }}
    >
      {site.shortName.charAt(0).toLowerCase()}
    </div>,
    { width: size, height: size, fonts: [await loadDisplayFont()] },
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
        background: palette.paper,
        color: palette.ink,
        fontFamily: 'Display',
      }}
    >
      <div style={{ display: 'flex', fontSize: 34 }}>{site.name}</div>
      <div
        style={{
          display: 'flex',
          maxWidth: 1000,
          fontSize: 132,
          lineHeight: 0.92,
          letterSpacing: -3,
        }}
      >
        {site.tagline}
      </div>
      <div style={{ display: 'flex', fontSize: 34, color: palette.muted }}>{site.domain}</div>
    </div>,
    { ...shareSize, fonts: [await loadDisplayFont()] },
  )
}
