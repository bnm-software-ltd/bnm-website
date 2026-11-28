'use client'

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useEffect, useRef } from 'react'

import type { WorkItem } from '@/content/home'

import { TileArt } from './TileArt'
import styles from './Work.module.css'

gsap.registerPlugin(ScrollTrigger)

/**
 * Featured work. The tiles are not links yet: there are no case studies
 * to open. Each one uncovers itself as it scrolls into view, and under a
 * mouse it floods with the light colour from wherever the pointer came in.
 */
export function Work({ items }: { items: WorkItem[] }) {
  const section = useRef<HTMLElement>(null)
  const tag = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const area = section.current
    if (!area) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const context = gsap.context(() => {
      for (const frame of gsap.utils.toArray<HTMLElement>(`.${styles.frame}`)) {
        const timeline = gsap.timeline({
          scrollTrigger: { trigger: frame, start: 'top 88%', once: true },
        })
        timeline
          .fromTo(
            frame,
            { '--cover': '100%' },
            { '--cover': '0%', duration: 1.2, ease: 'power3.inOut' },
          )
          .fromTo(
            frame.querySelectorAll(`.${styles.art}`),
            { scale: 1.3 },
            { scale: 1, duration: 1.6, ease: 'power3.out' },
            0,
          )
      }
    }, area)

    return () => context.revert()
  }, [])

  useEffect(() => {
    const area = section.current
    const label = tag.current
    if (!area || !label) return

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const moveX = gsap.quickTo(label, 'x', { duration: still ? 0 : 0.45, ease: 'power3.out' })
    const moveY = gsap.quickTo(label, 'y', { duration: still ? 0 : 0.45, ease: 'power3.out' })

    const frames = Array.from(area.querySelectorAll<HTMLElement>(`.${styles.frame}`))

    // A finger has no hover; these are for a mouse or a pen.
    const enter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const frame = event.currentTarget as HTMLElement
      const bounds = frame.getBoundingClientRect()
      // The flood starts from the point where the pointer crossed the edge.
      frame.style.setProperty('--from-x', `${event.clientX - bounds.left}px`)
      frame.style.setProperty('--from-y', `${event.clientY - bounds.top}px`)
      frame.dataset.over = 'true'
      label.dataset.shown = 'true'
    }

    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const frame = event.currentTarget as HTMLElement
      const bounds = frame.getBoundingClientRect()
      frame.style.setProperty(
        '--tilt-x',
        `${((event.clientX - bounds.left) / bounds.width - 0.5) * 2}`,
      )
      frame.style.setProperty(
        '--tilt-y',
        `${((event.clientY - bounds.top) / bounds.height - 0.5) * 2}`,
      )
      moveX(event.clientX)
      moveY(event.clientY)
    }

    const leave = (event: PointerEvent) => {
      const frame = event.currentTarget as HTMLElement
      frame.style.setProperty('--tilt-x', '0')
      frame.style.setProperty('--tilt-y', '0')
      delete frame.dataset.over
      delete label.dataset.shown
    }

    for (const frame of frames) {
      frame.addEventListener('pointerenter', enter)
      frame.addEventListener('pointermove', move)
      frame.addEventListener('pointerleave', leave)
    }

    return () => {
      for (const frame of frames) {
        frame.removeEventListener('pointerenter', enter)
        frame.removeEventListener('pointermove', move)
        frame.removeEventListener('pointerleave', leave)
      }
    }
  }, [])

  return (
    <section ref={section} className={styles.work}>
      <header className={styles.head}>
        <h2 className={styles.heading}>Featured work</h2>
        <p className={styles.note}>Case studies are on their way.</p>
      </header>

      <div className={styles.grid}>
        {items.map((item, index) => (
          <article key={index} className={styles.tile} data-tall={item.tall ? 'true' : undefined}>
            <div className={styles.frame}>
              <TileArt art={item.art} className={styles.art} />
              <div className={styles.flood}>
                <TileArt art={item.art} className={styles.art} />
              </div>
            </div>
            <div className={styles.caption}>
              <h3 className={styles.title}>{item.title}</h3>
              <p className={styles.kind}>{item.kind}</p>
            </div>
          </article>
        ))}
      </div>

      <div ref={tag} className={styles.tag} aria-hidden="true">
        <span>Coming soon</span>
      </div>
    </section>
  )
}
