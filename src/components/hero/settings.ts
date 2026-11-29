import { useSyncExternalStore } from 'react'

import type { PieceFinish, PieceShape } from './geometry'

/**
 * Everything about the scene that is worth trying a different value for.
 * The scene reads these every frame, and the tuning panel writes them.
 * The defaults below are what visitors get.
 */
export type Settings = {
  /** One shape for every piece, or the usual mix. */
  shape: PieceShape | 'mixed'
  /**
   * One finish for every piece, the mix of all of them, or `lacquer`:
   * black lacquer in three sheens, most pieces fully polished and a few
   * a little duller.
   */
  finish: PieceFinish | 'mixed' | 'lacquer'
  /**
   * How many pieces on a wide screen. Narrow screens, which are mostly
   * phones, stop at 40. 0 leaves it to the size of the screen entirely.
   */
  count: number
  /** A multiplier on the size of every piece. */
  size: number

  /** How strongly the pieces are drawn in round the mark. */
  pull: number
  /** How hard the pointer shoves pieces that are near it. */
  pointerForce: number
  /** How hard a click throws them. */
  clickForce: number

  /** Which pair of colours the lights open in. -1 uses the two custom colours and never changes. */
  mood: number
  colourA: string
  colourB: string
  /** How many of the lit orbs travel through the pile. */
  orbs: number
  orbLight: number
  /** The two coloured lights that wash the whole pile from behind. */
  wash: number
  /** The white spotlight on the mark. */
  keyLight: number
  /** A faint white light from the front, on everything. */
  fill: number
  /** How brightly the polished pieces mirror the room. */
  reflections: number
  /** Whether pieces further back fade into the dark. */
  haze: boolean
  /** How bright the far lights behind the pile are. */
  backdrop: number

  /** How loud everything is, 0 to 1. */
  volume: number
  /** The clink when two pieces strike, against the rest. */
  clinkLevel: number
  /** The low pulse on a click, against the rest. */
  pulseLevel: number
  /** A multiplier on the note every clink rings at. Under 1 is deeper. */
  clinkPitch: number
  /** How harsh the pulse is, 0 to 1. */
  pulseGrit: number
  /** The music on the way through the mark, against the rest. */
  musicLevel: number
}

/**
 * The colour in the scene comes from its lights, never from the objects.
 * Each pair is two lights that sit well together. A click moves on to the
 * next pair.
 */
export const moods = [
  { name: 'Orange and pink', colours: ['#ff6a2b', '#ff2e7e'] },
  { name: 'Cyan and violet', colours: ['#2ee6ff', '#6f5bff'] },
  { name: 'Lime and mint', colours: ['#c8ff3d', '#19e0a6'] },
  { name: 'Yellow and red', colours: ['#ffd23d', '#ff4d4d'] },
] as const

export const defaults: Settings = {
  shape: 'post',
  finish: 'lacquer',
  count: 64,
  size: 1,

  pull: 8,
  pointerForce: 0,
  clickForce: 21,

  mood: 0,
  colourA: '#ff6a2b',
  colourB: '#ff2e7e',
  orbs: 5,
  orbLight: 8,
  wash: 0.8,
  keyLight: 1600,
  fill: 1.56,
  reflections: 0.64,
  haze: true,
  backdrop: 1.55,

  // The sound is kept very low for now: the clinks barely there, the pulse off.
  volume: 0.7,
  clinkLevel: 0.05,
  pulseLevel: 0,
  clinkPitch: 0.75,
  pulseGrit: 0,
  musicLevel: 0.6,
}

const STORAGE_KEY = 'scene-settings-2'

/** Reads one setting from text, as it arrives from storage or the address bar. */
function parse<K extends keyof Settings>(key: K, text: string): Settings[K] | undefined {
  const fallback = defaults[key]
  if (typeof fallback === 'number') {
    const value = Number(text)
    return (Number.isFinite(value) ? value : undefined) as Settings[K] | undefined
  }
  if (typeof fallback === 'boolean') return (text === 'true') as Settings[K]
  return text as Settings[K]
}

/**
 * Starts from the defaults, then anything saved by the panel on this
 * machine, then anything in the address, so `?shape=ring&orbs=2` opens
 * the page that way.
 */
function load(): Settings {
  const loaded = { ...defaults }
  if (typeof window === 'undefined') return loaded

  const apply = (key: string, text: string) => {
    if (!(key in defaults)) return
    const name = key as keyof Settings
    const value = parse(name, text)
    if (value !== undefined) Object.assign(loaded, { [name]: value })
  }

  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >
    for (const [key, value] of Object.entries(saved)) apply(key, String(value))
  } catch {
    // Nothing saved, or storage is unavailable. The defaults stand.
  }

  for (const [key, value] of new URLSearchParams(window.location.search)) apply(key, value)

  return loaded
}

let current = load()
const listeners = new Set<() => void>()

function publish(next: Settings, remember: boolean) {
  current = next
  try {
    if (remember) {
      // Only what differs from the defaults is kept, so a default that
      // changes later still comes through unless it was set by hand here.
      const changed = Object.entries(next).filter(
        ([key, value]) => value !== defaults[key as keyof Settings],
      )
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(changed)))
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Storage is unavailable. The change still applies until the page reloads.
  }
  for (const listener of listeners) listener()
}

export const settings = {
  get: () => current,
  set: (patch: Partial<Settings>) => publish({ ...current, ...patch }, true),
  reset: () => publish({ ...defaults }, false),
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

/** The settings, for anything that has to re-render when one changes. */
export function useSettings() {
  return useSyncExternalStore(settings.subscribe, settings.get, () => defaults)
}
