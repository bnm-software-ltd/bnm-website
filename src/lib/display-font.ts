import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * A static cut of the typeface (semibold, normal width) for images
 * generated at build time. The image renderer cannot read the variable
 * WOFF2 the pages use, so this TTF sits beside it. It is never sent to
 * visitors.
 */
export async function loadDisplayFont() {
  const data = await readFile(join(process.cwd(), 'src/fonts/saira-semibold.ttf'))

  return {
    name: 'Display',
    data,
    weight: 600 as const,
    style: 'normal' as const,
  }
}
