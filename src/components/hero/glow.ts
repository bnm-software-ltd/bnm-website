import { DataTexture, LinearFilter, RGBAFormat } from 'three'

/**
 * A soft round glow, used for every orb. Each pixel is worked out here
 * from its distance to the centre. Drawing it as a canvas gradient is
 * shorter, but Safari dithers those, and enlarged to the size of a glow
 * the dither shows as a scatter of coloured dots.
 */
export function makeGlow(size = 256) {
  const pixels = new Uint8Array(size * size * 4)
  const middle = (size - 1) / 2

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.min(1, Math.hypot(x - middle, y - middle) / middle)
      // A bright core, then a long tail that reaches nothing exactly at the edge.
      const core = Math.exp(-distance * distance * 34) * 0.6
      const tail = Math.pow(1 - distance, 2.4) * 0.4
      const at = (y * size + x) * 4
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 255
      pixels[at + 3] = Math.round((core + tail) * 255)
    }
  }

  const texture = new DataTexture(pixels, size, size, RGBAFormat)
  texture.magFilter = LinearFilter
  texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}
