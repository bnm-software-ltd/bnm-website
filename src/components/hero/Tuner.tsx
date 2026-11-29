'use client'

import { useState } from 'react'

import { moods, settings, useSettings, type Settings } from './settings'
import styles from './Tuner.module.css'

/**
 * A panel for trying the scene different ways: one shape or the mix, how
 * many, how they move, and every light. It only shows while developing,
 * or with ?tune on the end of the address. Changes are kept on this
 * machine until Reset.
 */

const shapes: [Settings['shape'], string][] = [
  ['mixed', 'Mixed'],
  ['pebble', 'Rounded block'],
  ['baton', 'Rounded bar'],
  ['ring', 'Ring'],
  ['puck', 'Disc'],
  ['block', 'Block'],
  ['slab', 'Slab'],
  ['tile', 'Tile'],
  ['post', 'Post'],
  ['wedge', 'Wedge'],
  ['offcut', 'Offcut'],
]

const finishes: [Settings['finish'], string][] = [
  ['lacquer', 'Lacquer, three sheens'],
  ['gloss', 'Lacquer, polished'],
  ['glossSoft', 'Lacquer, duller'],
  ['glossSofter', 'Lacquer, dullest'],
  ['mixed', 'Mixed'],
  ['chrome', 'Chrome'],
  ['satin', 'Satin'],
  ['matteDark', 'Matte dark'],
  ['matteLight', 'Matte pale'],
]

type ChoiceProps<Value extends string | number> = {
  label: string
  value: Value
  options: [Value, string][]
  onChange: (value: Value) => void
}

function Choice<Value extends string | number>({
  label,
  value,
  options,
  onChange,
}: ChoiceProps<Value>) {
  return (
    <label className={styles.row}>
      <span>{label}</span>
      <select
        value={String(value)}
        onChange={(event) => {
          const picked = options.find(([option]) => String(option) === event.target.value)
          if (picked) onChange(picked[0])
        }}
      >
        {options.map(([option, name]) => (
          <option key={String(option)} value={String(option)}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

type SlideProps = {
  label: string
  value: number
  min: number
  max: number
  step: number
  /** What to print in place of the number, for a value that means something special. */
  note?: string
  onChange: (value: number) => void
}

function Slide({ label, value, min, max, step, note, onChange }: SlideProps) {
  return (
    <label className={styles.row}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{note ?? value}</output>
    </label>
  )
}

export function Tuner() {
  const tune = useSettings()
  const [open, setOpen] = useState(true)
  const [copied, setCopied] = useState(false)

  const set = settings.set
  const custom = tune.mood < 0

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(tune, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // No clipboard access. Nothing to do but leave the button as it was.
    }
  }

  return (
    <aside className={styles.tuner} data-scene-ignore aria-label="Scene settings">
      <button type="button" className={styles.toggle} onClick={() => setOpen(!open)}>
        {open ? 'Hide settings' : 'Settings'}
      </button>

      {open ? (
        <div className={styles.body}>
          <fieldset>
            <legend>Objects</legend>
            <Choice
              label="Shape"
              value={tune.shape}
              options={shapes}
              onChange={(shape) => set({ shape })}
            />
            <Choice
              label="Finish"
              value={tune.finish}
              options={finishes}
              onChange={(finish) => set({ finish })}
            />
            <Slide
              label="How many"
              value={tune.count}
              min={0}
              max={64}
              step={1}
              note={tune.count === 0 ? 'Auto' : undefined}
              onChange={(count) => set({ count })}
            />
            <Slide
              label="Size"
              value={tune.size}
              min={0.5}
              max={1.8}
              step={0.05}
              onChange={(size) => set({ size })}
            />
          </fieldset>

          <fieldset>
            <legend>Movement</legend>
            <Slide
              label="Pull to logo"
              value={tune.pull}
              min={4}
              max={32}
              step={1}
              onChange={(pull) => set({ pull })}
            />
            <Slide
              label="Pointer push"
              value={tune.pointerForce}
              min={0}
              max={80}
              step={1}
              onChange={(pointerForce) => set({ pointerForce })}
            />
            <Slide
              label="Click blast"
              value={tune.clickForce}
              min={0}
              max={40}
              step={1}
              onChange={(clickForce) => set({ clickForce })}
            />
          </fieldset>

          <fieldset>
            <legend>Lights</legend>
            <Choice
              label="Colours"
              value={tune.mood}
              options={[
                ...moods.map((mood, index): [number, string] => [index, mood.name]),
                [-1, 'Custom'],
              ]}
              onChange={(mood) => set({ mood })}
            />
            {custom ? (
              <div className={styles.row}>
                <span>Custom pair</span>
                <span className={styles.swatches}>
                  <input
                    type="color"
                    aria-label="First light colour"
                    value={tune.colourA}
                    onChange={(event) => set({ colourA: event.target.value })}
                  />
                  <input
                    type="color"
                    aria-label="Second light colour"
                    value={tune.colourB}
                    onChange={(event) => set({ colourB: event.target.value })}
                  />
                </span>
              </div>
            ) : null}
            <Slide
              label="Orbs"
              value={tune.orbs}
              min={0}
              max={5}
              step={1}
              onChange={(orbs) => set({ orbs })}
            />
            <Slide
              label="Orb brightness"
              value={tune.orbLight}
              min={0}
              max={120}
              step={2}
              onChange={(orbLight) => set({ orbLight })}
            />
            <Slide
              label="Colour wash"
              value={tune.wash}
              min={0}
              max={3}
              step={0.05}
              onChange={(wash) => set({ wash })}
            />
            <Slide
              label="Logo spotlight"
              value={tune.keyLight}
              min={0}
              max={1600}
              step={20}
              onChange={(keyLight) => set({ keyLight })}
            />
            <Slide
              label="Front light"
              value={tune.fill}
              min={0}
              max={2}
              step={0.02}
              onChange={(fill) => set({ fill })}
            />
            <Slide
              label="Reflections"
              value={tune.reflections}
              min={0}
              max={1.5}
              step={0.02}
              onChange={(reflections) => set({ reflections })}
            />
            <Slide
              label="Far lights"
              value={tune.backdrop}
              min={0}
              max={2}
              step={0.05}
              onChange={(backdrop) => set({ backdrop })}
            />
            <label className={styles.row}>
              <span>Haze</span>
              <input
                type="checkbox"
                checked={tune.haze}
                onChange={(event) => set({ haze: event.target.checked })}
              />
            </label>
          </fieldset>

          <fieldset>
            <legend>Sound</legend>
            <Slide
              label="Volume"
              value={tune.volume}
              min={0}
              max={1}
              step={0.05}
              onChange={(volume) => set({ volume })}
            />
            <Slide
              label="Clinks"
              value={tune.clinkLevel}
              min={0}
              max={2}
              step={0.05}
              onChange={(clinkLevel) => set({ clinkLevel })}
            />
            <Slide
              label="Clink pitch"
              value={tune.clinkPitch}
              min={0.4}
              max={2}
              step={0.05}
              onChange={(clinkPitch) => set({ clinkPitch })}
            />
            <Slide
              label="Click pulse"
              value={tune.pulseLevel}
              min={0}
              max={2}
              step={0.05}
              onChange={(pulseLevel) => set({ pulseLevel })}
            />
            <Slide
              label="Pulse grit"
              value={tune.pulseGrit}
              min={0}
              max={1}
              step={0.05}
              onChange={(pulseGrit) => set({ pulseGrit })}
            />
            <Slide
              label="Tunnel music"
              value={tune.musicLevel}
              min={0}
              max={1.5}
              step={0.05}
              note="Plays further down the page, on the way through the logo."
              onChange={(musicLevel) => set({ musicLevel })}
            />
          </fieldset>

          <div className={styles.actions}>
            <button type="button" onClick={copy}>
              {copied ? 'Copied' : 'Copy settings'}
            </button>
            <button type="button" onClick={settings.reset}>
              Reset
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  )
}
