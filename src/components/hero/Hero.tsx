'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Mark } from '@/components/Mark'
import { site } from '@/lib/site'

import styles from './Hero.module.css'
import type { Pointer } from './Scene'

// The 3D scene is a large download, so it arrives after the page has painted.
const Scene = dynamic(() => import('./Scene'), { ssr: false })

const reducedMotion = '(prefers-reduced-motion: reduce)'
const narrow = '(max-width: 700px)'

let webgl: boolean | undefined

function hasWebGL() {
  if (webgl === undefined) {
    try {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
      webgl = Boolean(context)
      // Hand the test context straight back; browsers only allow a few.
      context?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      webgl = false
    }
  }
  return webgl
}

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** True in the browser once it is known the scene can run. */
function useCanRender() {
  return useSyncExternalStore(
    () => () => {},
    hasWebGL,
    () => false,
  )
}

export function Hero() {
  const section = useRef<HTMLElement>(null)
  const pointer = useRef<Pointer>({ x: 0, y: 0, active: false, presses: 0 })
  const release = useRef(0)

  const [ready, setReady] = useState(false)
  const [inView, setInView] = useState(true)

  const still = useMediaQuery(reducedMotion)
  const compact = useMediaQuery(narrow)
  const live = useCanRender() && !still

  const onReady = useCallback(() => setReady(true), [])

  useEffect(() => {
    const element = section.current
    if (!element || !live) return

    const track = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect()
      pointer.current.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
      pointer.current.y = -(((event.clientY - bounds.top) / bounds.height) * 2 - 1)
      pointer.current.active = true
    }
    const press = (event: PointerEvent) => {
      track(event)
      const inside = Math.abs(pointer.current.x) <= 1 && Math.abs(pointer.current.y) <= 1
      if (inside) pointer.current.presses += 1
    }
    const drop = () => {
      pointer.current.active = false
    }
    const lift = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') drop()
    }
    const scroll = () => {
      release.current = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * 0.85)))
    }

    const watcher = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? true))
    watcher.observe(element)

    window.addEventListener('pointermove', track, { passive: true })
    window.addEventListener('pointerdown', press, { passive: true })
    window.addEventListener('pointerup', lift, { passive: true })
    window.addEventListener('pointercancel', drop, { passive: true })
    window.addEventListener('scroll', scroll, { passive: true })
    document.documentElement.addEventListener('pointerleave', drop)
    window.addEventListener('blur', drop)
    scroll()

    return () => {
      watcher.disconnect()
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('pointerup', lift)
      window.removeEventListener('pointercancel', drop)
      window.removeEventListener('scroll', scroll)
      document.documentElement.removeEventListener('pointerleave', drop)
      window.removeEventListener('blur', drop)
    }
  }, [live])

  return (
    <section ref={section} className={styles.hero}>
      <div className={styles.stage} aria-hidden="true">
        <Mark className={styles.flat} />
        {live ? (
          <div className={styles.scene} data-ready={ready}>
            <Scene
              pointer={pointer}
              release={release}
              paused={!inView}
              compact={compact}
              onReady={onReady}
            />
          </div>
        ) : null}
      </div>

      <div className={styles.foot}>
        <h1 className={styles.tagline}>{site.tagline}</h1>
        <p className={styles.cue}>Scroll</p>
      </div>
    </section>
  )
}
