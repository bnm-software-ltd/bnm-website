import { CanvasTexture, SRGBColorSpace } from 'three'

import { ART, compositions } from '@/components/work/compositions'
import type { WorkArt } from '@/content/home'
import { palette } from '@/lib/palette'

/**
 * A project's stand-in artwork as a picture, for the front of a sheet in
 * the tunnel. It is painted the way a tile shows it under the pointer:
 * dark on the page's off-white. The artwork fills the picture and loses
 * whatever does not fit, top and bottom, as it does on a tile.
 *
 * When a project has a real image, this is the one place that changes:
 * load the image into a texture here and return that.
 */

const WIDTH = 1024
const HEIGHT = 640
/** How heavy an outline is, in the picture's own pixels. */
const LINE = 2.5

export function paintArt(art: WorkArt) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT

  const context = canvas.getContext('2d')
  if (context) {
    context.fillStyle = palette.fore
    context.fillRect(0, 0, WIDTH, HEIGHT)
    context.fillStyle = palette.ground
    context.strokeStyle = palette.ground
    context.lineJoin = 'round'

    const fit = Math.max(WIDTH / ART.width, HEIGHT / ART.height)
    const left = (WIDTH - ART.width * fit) / 2
    const top = (HEIGHT - ART.height * fit) / 2

    for (const layer of compositions[art]) {
      for (const shape of layer.shapes) {
        const size = fit * (shape.scale ?? 1)
        context.setTransform(
          size,
          0,
          0,
          size,
          left + (shape.x ?? 0) * fit,
          top + (shape.y ?? 0) * fit,
        )
        const path = new Path2D(shape.d)
        if (shape.filled) {
          context.fill(path)
        } else {
          context.lineWidth = LINE / size
          context.stroke(path)
        }
      }
    }
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
