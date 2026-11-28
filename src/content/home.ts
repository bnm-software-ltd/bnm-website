import { site } from '@/lib/site'

/**
 * Copy and projects for the home page. Everything here is a stand-in
 * until the real words and case studies are ready.
 */

export const statement = `${site.name} is a software studio in ${site.city}. We design and build websites, apps and games, and we put most of our effort into how they feel to use.`

export type WorkArt = 'mark' | 'slabs' | 'offcuts' | 'echo'

export type WorkItem = {
  title: string
  kind: string
  art: WorkArt
  /** Taller tiles break up the grid. */
  tall?: boolean
}

export const work: WorkItem[] = [
  { title: 'Project title', kind: 'Website', art: 'mark' },
  { title: 'Project title', kind: 'Game', art: 'slabs', tall: true },
  { title: 'Project title', kind: 'App', art: 'offcuts', tall: true },
  { title: 'Project title', kind: 'Website', art: 'echo' },
]
