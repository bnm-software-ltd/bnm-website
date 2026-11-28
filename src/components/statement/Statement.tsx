'use client'

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useEffect, useRef, useState } from 'react'

import styles from './Statement.module.css'

gsap.registerPlugin(ScrollTrigger)

type Layout = {
  width: number
  height: number
  path: string
}

type Corner = readonly [number, number]

/** How far along a corner's arms the handles sit to draw a quarter circle. */
const ROUND = 0.5523

/**
 * A line through the given corners, each one turned on as wide a curve as
 * the straights either side of it leave room for.
 */
function sweep(corners: Corner[], largest: number) {
  const first = corners[0]!
  let path = `M${first[0]} ${first[1]}`

  for (let i = 1; i < corners.length - 1; i += 1) {
    const [x, y] = corners[i]!
    const before = corners[i - 1]!
    const after = corners[i + 1]!

    const inLength = Math.hypot(x - before[0], y - before[1])
    const outLength = Math.hypot(after[0] - x, after[1] - y)
    // The first and last straights belong to one corner; the rest are shared.
    const inRoom = i === 1 ? inLength : inLength / 2
    const outRoom = i === corners.length - 2 ? outLength : outLength / 2
    const radius = Math.min(largest, inRoom, outRoom)

    const startX = x + ((before[0] - x) / inLength) * radius
    const startY = y + ((before[1] - y) / inLength) * radius
    const endX = x + ((after[0] - x) / outLength) * radius
    const endY = y + ((after[1] - y) / outLength) * radius

    const c1x = startX + (x - startX) * ROUND
    const c1y = startY + (y - startY) * ROUND
    const c2x = endX + (x - endX) * ROUND
    const c2y = endY + (y - endY) * ROUND

    path += `L${startX} ${startY}C${c1x} ${c1y} ${c2x} ${c2y} ${endX} ${endY}`
  }

  const last = corners[corners.length - 1]!
  return `${path}L${last[0]} ${last[1]}`
}

/**
 * The studio's opening statement. A line drops in from under the logo,
 * swings out round the words and comes back beneath them, drawn by the
 * scroll, and the words come up to full strength as it passes.
 */
export function Statement({ text }: { text: string }) {
  const section = useRef<HTMLElement>(null)
  const copy = useRef<HTMLParagraphElement>(null)
  const line = useRef<SVGPathElement>(null)
  const [layout, setLayout] = useState<Layout | null>(null)

  useEffect(() => {
    const area = section.current
    const words = copy.current
    if (!area || !words) return

    const measure = () => {
      const bounds = area.getBoundingClientRect()
      const text = words.getBoundingClientRect()
      const width = bounds.width
      const height = bounds.height
      const top = text.top - bounds.top
      const bottom = text.bottom - bounds.top
      const left = text.left - bounds.left
      const right = text.right - bounds.left

      const gap = Math.max(40, Math.min(width * 0.055, 96))
      const edge = Math.max(14, left * 0.5)
      const middle = width / 2
      const outside = Math.min(width - edge, Math.max(right + gap, width * 0.84))
      const above = top - gap
      const below = bottom + gap

      setLayout({
        width,
        height,
        path: sweep(
          [
            [middle, 0],
            [middle, above],
            [outside, above],
            [outside, below],
            [left + 2, below],
            [left + 2, height],
          ],
          Math.min(width * 0.2, 300),
        ),
      })
    }

    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(words)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const area = section.current
    const words = copy.current
    const stroke = line.current
    if (!layout || !area || !words || !stroke) return

    const length = stroke.getTotalLength()
    stroke.style.strokeDasharray = `${length}`

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stroke.style.strokeDashoffset = '0'
      return
    }

    const context = gsap.context(() => {
      gsap.fromTo(
        stroke,
        { strokeDashoffset: length },
        {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: { trigger: area, start: 'top 82%', end: 'bottom 62%', scrub: 0.6 },
        },
      )

      gsap.fromTo(
        words.children,
        { opacity: 0.22 },
        {
          opacity: 1,
          ease: 'none',
          stagger: 0.08,
          scrollTrigger: { trigger: words, start: 'top 78%', end: 'bottom 52%', scrub: 0.4 },
        },
      )
    }, area)

    return () => context.revert()
  }, [layout])

  return (
    <section ref={section} className={styles.statement}>
      <svg
        className={styles.trace}
        viewBox={layout ? `0 0 ${layout.width} ${layout.height}` : undefined}
        aria-hidden="true"
        focusable="false"
      >
        <path ref={line} d={layout?.path} />
      </svg>

      <p ref={copy} className={styles.copy}>
        {text.split(' ').map((word, index) => (
          <span key={index}>{word} </span>
        ))}
      </p>
    </section>
  )
}
