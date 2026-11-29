'use client'

import { sound, useSoundState } from '@/components/hero/sound'
import { useLive } from '@/lib/live'

import styles from './SoundToggle.module.css'

/**
 * Turns the sound on and off, from the same corner of the screen
 * wherever the page has got to. Only shown where the scenes run, since
 * nothing else on the page makes a sound.
 */
export function SoundToggle() {
  const live = useLive()
  const state = useSoundState()

  if (!live) return null

  return (
    <button
      type="button"
      className={styles.toggle}
      data-scene-ignore
      data-sound-toggle
      aria-pressed={state === 'on'}
      onClick={() => {
        // A browser stays silent until the first click. If that is all
        // that was missing, this press is the click, and nothing is muted.
        if (state === 'waiting') sound.unlock()
        else sound.setMuted(state === 'on')
      }}
    >
      {state === 'on' ? 'Sound on' : 'Sound off'}
    </button>
  )
}
