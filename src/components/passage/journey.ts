/**
 * What the section and its scene share: how long the section is, what
 * the page tells the scene, and what the scene tells the music.
 */

/** How many screens of scrolling the section holds its scene still for. */
export const SCREENS = 10.9

/** Written by the section and read by the scene every frame. */
export type Journey = {
  /** How far the section has come up into view before it holds, 0 to 1. */
  enter: number
  /** How far the page has scrolled through the section while it holds, 0 to 1. */
  progress: number
  /** The pointer over the section, -1 to 1 each way, y upwards. */
  x: number
  y: number
  active: boolean
  /** Counts clicks and taps. */
  presses: number
}

/**
 * Where the flight has got to, as the music needs to know it. Each of
 * them runs from 0 to 1. The scene writes them while it is drawing, and the
 * section sets them back to nothing when it is not.
 */
export const flightSound = {
  /** How far into the experience the page is at all: 0 anywhere else on the page. */
  near: 0,
  /** How deep into the tunnel the camera is. */
  depth: 0,
  /** How fast the page is being scrolled. */
  rush: 0,
  /** How far into the fast stretch it is. */
  busy: 0,
  /** How far into the calm stretch it is. */
  calm: 0,
}

export function quietFlightSound() {
  flightSound.near = 0
  flightSound.depth = 0
  flightSound.rush = 0
  flightSound.busy = 0
  flightSound.calm = 0
}
