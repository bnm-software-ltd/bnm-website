'use client'

import { ScrollTrigger } from 'gsap/ScrollTrigger'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'

import type { WorkItem } from '@/content/home'
import { useLive } from '@/lib/live'

import { flightSound, quietFlightSound, SCREENS, type Journey } from './journey'
import styles from './Passage.module.css'
import { music } from './score'

// The scene shares the hero's large download, and is not asked for until the page is nearly at it.
const Scene = dynamic(() => import('./PassageScene'), { ssr: false })

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** How much of the music is heard across the rest of the page, against how much in the tunnel. */
const BED = 0.36

/**
 * The way from the opening statement to the work. The mark comes back,
 * turns once as the page scrolls, tips its top towards the camera, and
 * the camera goes in through it. Inside is a tunnel in four stretches:
 * marbled colour, a lattice of lines of light, a dark hall, and a bright,
 * still corridor. On the way through, the projects are shown one at a
 * time, each on a sheet that comes to the camera and is named in the
 * corner while it is there.
 * It ends by backing out through the opening in the mark's bowl, to
 * leave the mark standing as the logo.
 *
 * The section is many screens tall and holds its scene still in view for
 * all of that, so the scroll is what moves the camera. Anyone who has
 * asked for reduced motion, or has no WebGL, does not get the section at
 * all: the page goes straight from the statement to the work.
 *
 * It also keeps the music going. That plays quietly across the whole
 * page, and swells and changes with the flight.
 */
export function Passage({ work }: { work: WorkItem[] }) {
  const section = useRef<HTMLElement>(null)
  const journey = useRef<Journey>({
    enter: 0,
    progress: 0,
    x: 0,
    y: 0,
    active: false,
    presses: 0,
  })

  const [near, setNear] = useState(false)
  const [inView, setInView] = useState(false)
  const [ready, setReady] = useState(false)
  // The project being named. The name stays put while it fades, so it is kept apart from whether it shows.
  const [named, setNamed] = useState(0)
  const [naming, setNaming] = useState(false)

  const live = useLive()

  const onReady = useCallback(() => setReady(true), [])
  const onShow = useCallback((index: number) => {
    setNaming(index >= 0)
    if (index >= 0) setNamed(index)
  }, [])

  useEffect(() => {
    const element = section.current
    if (!element || !live) return

    const measure = () => {
      const bounds = element.getBoundingClientRect()
      const screen = window.innerHeight
      const { current } = journey
      current.enter = clamp((screen - bounds.top) / screen)
      current.progress = clamp(-bounds.top / Math.max(1, bounds.height - screen))
      // The scene comes up out of the dark as the section arrives.
      element.style.setProperty('--arrive', `${clamp(current.enter * 1.7 - 0.25)}`)
    }

    const track = (event: PointerEvent) => {
      journey.current.x = (event.clientX / window.innerWidth) * 2 - 1
      journey.current.y = -((event.clientY / window.innerHeight) * 2 - 1)
      journey.current.active = true
    }
    const press = (event: PointerEvent) => {
      track(event)
      journey.current.presses += 1
    }
    const drop = () => {
      journey.current.active = false
    }
    const lift = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') drop()
    }

    const loader = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setNear(true)
      },
      { rootMargin: '150% 0px' },
    )
    const watcher = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? false))
    loader.observe(element)
    watcher.observe(element)

    // A few times a second the music is told where the page has got to.
    // A hidden tab hears nothing.
    const conduct = window.setInterval(() => {
      if (document.hidden) {
        music.update(0, 0, 0, 0)
        return
      }
      const { near: close, depth, rush, calm } = flightSound
      music.update(BED + (1 - BED) * close, depth * close, rush * close, calm * close)
    }, 150)

    element.addEventListener('pointermove', track, { passive: true })
    element.addEventListener('pointerdown', press, { passive: true })
    element.addEventListener('pointerup', lift, { passive: true })
    element.addEventListener('pointercancel', drop, { passive: true })
    element.addEventListener('pointerleave', drop, { passive: true })
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure, { passive: true })
    measure()

    // The section adds many screens of height. Anything further down the
    // page that was measured before it existed is measured again.
    ScrollTrigger.refresh()

    return () => {
      loader.disconnect()
      watcher.disconnect()
      window.clearInterval(conduct)
      element.removeEventListener('pointermove', track)
      element.removeEventListener('pointerdown', press)
      element.removeEventListener('pointerup', lift)
      element.removeEventListener('pointercancel', drop)
      element.removeEventListener('pointerleave', drop)
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      quietFlightSound()
      music.update(0, 0, 0, 0)
    }
  }, [live])

  // Out of view the scene stops drawing, so the music is taken back to its quiet level here.
  useEffect(() => {
    if (!inView) quietFlightSound()
  }, [inView])

  if (!live) return null

  const project = work[named]

  return (
    <section
      ref={section}
      className={styles.passage}
      style={{ '--screens': SCREENS + 1 } as CSSProperties}
    >
      <div className={styles.stage} aria-hidden="true">
        <div className={styles.scene} data-ready={ready}>
          {near ? (
            <Scene
              journey={journey}
              work={work}
              paused={!inView}
              onReady={onReady}
              onShow={onShow}
            />
          ) : null}
        </div>
        {project ? (
          <div className={styles.name} data-shown={naming && inView}>
            <p className={styles.title}>{project.title}</p>
            <p className={styles.kind}>{project.kind}</p>
          </div>
        ) : null}
      </div>
    </section>
  )
}
