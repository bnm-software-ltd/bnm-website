import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * A static cut of the display face (extra bold, full width) for images
 * generated at build time. The image renderer cannot read the variable
 * WOFF2 the pages use, so this TTF sits beside it. It is never sent to
 * visitors.
 */
export async function loadDisplayFont() {
  const data = await readFile(join(process.cwd(), 'src/fonts/archivo-expanded-extrabold.ttf'))

  return {
    name: 'Display',
    data,
    weight: 800 as const,
    style: 'normal' as const,
  }
}
