/**
 * Fails if the business name or domain appears as text anywhere outside
 * site.config.ts. That keeps a rename down to one file.
 *
 * Run with `pnpm check:brand`. Node runs this file directly; it needs no
 * build step.
 */

import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'

import { site } from '../site.config.ts'

const root = join(import.meta.dirname, '..')

/** Folders that are generated or vendored. */
const skipDirs = new Set(['.git', '.next', '.wrangler', 'node_modules', 'out'])

/** Files allowed to contain the name. */
const skipFiles = new Set(['site.config.ts', 'pnpm-lock.yaml'])

const textExtensions = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.md',
  '.mdx',
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.html',
  '.svg',
  '.txt',
  '.xml',
  '.webmanifest',
])

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Longest first, so the legal name is reported in preference to the
// trading name it contains. The short name only counts as a whole word.
const terms = [
  { label: 'legal name', pattern: new RegExp(escape(site.legalName), 'g') },
  { label: 'name', pattern: new RegExp(escape(site.name), 'g') },
  { label: 'domain', pattern: new RegExp(escape(site.domain), 'g') },
  { label: 'short name', pattern: new RegExp(`\\b${escape(site.shortName)}\\b`, 'g') },
]

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) yield* walk(join(dir, entry.name))
    } else if (entry.isFile()) {
      const path = join(dir, entry.name)
      if (!skipFiles.has(relative(root, path)) && textExtensions.has(extname(entry.name))) {
        yield path
      }
    }
  }
}

const findings: string[] = []

for await (const path of walk(root)) {
  const lines = (await readFile(path, 'utf8')).split('\n')

  lines.forEach((line, index) => {
    const term = terms.find(({ pattern }) => {
      pattern.lastIndex = 0
      return pattern.test(line)
    })
    if (term) {
      findings.push(`${relative(root, path)}:${index + 1}  ${term.label}  ${line.trim()}`)
    }
  })
}

if (findings.length > 0) {
  console.error('The business name or domain appears outside site.config.ts:\n')
  console.error(findings.join('\n'))
  console.error('\nRead it from the config, or use the <Brand /> component in copy.')
  process.exit(1)
}

console.log('Brand check passed: the name and domain only appear in site.config.ts.')

const missing = [
  site.legal.companyNumber ? null : 'legal.companyNumber',
  site.legal.registeredOffice ? null : 'legal.registeredOffice',
].filter(Boolean)

if (missing.length > 0) {
  console.warn(
    `\nStill to fill in site.config.ts before the full site launches: ${missing.join(', ')}.`,
  )
}
