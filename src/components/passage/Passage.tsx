'use client'

import { ScrollTrigger } from 'gsap/ScrollTrigger'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'

import { sound, useSoundState } from '@/components/hero/sound'
import { useLive } from '@/lib/live'

import styles from './Passage.module.css'
import type { Journey } from './PassageScene'
import { music } from './score'

// The scene shares the hero's large download, and is not asked for until the page is nearly at it.
const Scene = dynamic(() => import('./PassageScene'), { ssr: false })

const clamp = (value: number) => Math.min(1, Math.max(0, value))

const soundLabel = { off: 'Sound off', waiting: 'Turn sound on', on: 'Sound on' } as const

/**
 * The way from the opening statement to the work. The mark comes back,
 * turns once as the page scrolls, tips its top towards the camera, and
 * the camera goes in through it and down a tunnel of moving colour.
 *
 * The section is several screens tall and holds its scene still in view
 * for all of that, so the scroll is what moves the camera. Anyone who has
 * asked for reduced motion, or has no WebGL, does not get the section at
 * all: the page goes straight from the statement to the work.
 */
export function Passage() {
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

  const live = useLive()
  const state = useSoundState()

  const onReady = useCallback(() => setReady(true), [])

  useEffect(() => {
    const element = section.current
    if (!element || !live) return

    const measure = () => {
      const bounds = element.getBoundingClientRect()
      const screen = window.innerHeight
      const { current } = journey
      current.enter = clamp((screen - bounds.top) / screen)
      current.progress = clamp(-bounds.top / Math.max(1, bounds.height - screen))
      // The scene comes up out of the dark as the section arrives, and
      // the sound button goes with the tunnel when that fades out.
      element.style.setProperty('--arrive', `${clamp(current.enter * 1.7 - 0.25)}`)
      element.style.setProperty('--leave', `${clamp((0.97 - current.progress) / 0.07)}`)
    }

    const track = (event: PointerEvent) => {
      journey.current.x = (event.clientX / window.innerWidth) * 2 - 1
      journey.current.y = -((event.clientY / window.innerHeight) * 2 - 1)
      journey.current.active = true
    }
    const press = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-scene-ignore]')) return
      track(event)
      journey.current.presses += 1
    }
    const drop = () => {
      journey.current.active = false
    }
    const lift = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') drop()
    }
    // A hidden tab stops drawing, so nothing would tell the music to stop.
    const hide = () => {
      if (document.hidden) music.update(0, 0, 0)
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

    element.addEventListener('pointermove', track, { passive: true })
    element.addEventListener('pointerdown', press, { passive: true })
    element.addEventListener('pointerup', lift, { passive: true })
    element.addEventListener('pointercancel', drop, { passive: true })
    element.addEventListener('pointerleave', drop, { passive: true })
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure, { passive: true })
    document.addEventListener('visibilitychange', hide)
    measure()

    // The section adds several screens of height. Anything further down
    // the page that was measured before it existed is measured again.
    ScrollTrigger.refresh()

    return () => {
      loader.disconnect()
      watcher.disconnect()
      element.removeEventListener('pointermove', track)
      element.removeEventListener('pointerdown', press)
      element.removeEventListener('pointerup', lift)
      element.removeEventListener('pointercancel', drop)
      element.removeEventListener('pointerleave', drop)
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
      document.removeEventListener('visibilitychange', hide)
      music.update(0, 0, 0)
    }
  }, [live])

  // Out of view the scene stops drawing, so it is told here that the music should stop too.
  useEffect(() => {
    if (!inView) music.update(0, 0, 0)
  }, [inView])

  if (!live) return null

  return (
    <section ref={section} className={styles.passage}>
      <div className={styles.stage}>
        <div className={styles.scene} data-ready={ready} aria-hidden="true">
          {near ? <Scene journey={journey} paused={!inView} onReady={onReady} /> : null}
        </div>

        <button
          type="button"
          className={styles.sound}
          data-scene-ignore
          aria-pressed={state === 'on'}
          onClick={() => {
            // Pressing it is itself the leave a browser needs. If that is all that was missing, leave it on.
            if (state === 'waiting') sound.unlock()
            else sound.setMuted(state === 'on')
          }}
        >
          {soundLabel[state]}
        </button>
      </div>
    </section>
  )
}
