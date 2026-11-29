import { Hero } from '@/components/hero/Hero'
import { Passage } from '@/components/passage/Passage'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { SmoothScroll } from '@/components/SmoothScroll'
import { SoundToggle } from '@/components/SoundToggle'
import { Statement } from '@/components/statement/Statement'
import { Work } from '@/components/work/Work'
import { statement, work } from '@/content/home'

export default function Home() {
  return (
    <>
      <SmoothScroll />
      <SiteHeader />
      <main>
        <Hero />
        <Statement text={statement} />
        <Passage work={work} />
        <Work items={work} />
      </main>
      <SiteFooter />
      <SoundToggle />
    </>
  )
}
