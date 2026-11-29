'use client'

import { useSyncExternalStore } from 'react'

const reducedMotion = '(prefers-reduced-motion: reduce)'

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

/** True in the browser once it is known a 3D scene can run. */
function useCanRender() {
  return useSyncExternalStore(
    () => () => {},
    hasWebGL,
    () => false,
  )
}

/**
 * Whether the 3D scenes should run: the browser can draw them, and the
 * visitor has not asked their system for reduced motion.
 */
export function useLive() {
  const still = useMediaQuery(reducedMotion)
  return useCanRender() && !still
}
