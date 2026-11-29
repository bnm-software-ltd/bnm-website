import { settings } from '@/components/hero/settings'
import { roomResponse, sound, type Rig } from '@/components/hero/sound'

/**
 * The site's music. Like the scenes' other sounds it is made in the
 * browser as it plays, and there is no audio file. It is four chords,
 * held for two bars each and going round for as long as the page is
 * open with the sound on.
 *
 * Across most of the page it is quiet: a soft, dull pad with two notes a
 * bar over it. On the way through the mark it swells, and more comes in
 * the deeper the camera goes:
 *
 * - the pad brightens
 * - a low note arrives under it as the mark tips over
 * - a pattern of plucked notes comes in on the way into the tunnel
 * - drums once well inside: three hand drums and a shaker, struck and
 *   left to ring in a big dark hall. They are at their busiest in the
 *   fast stretch. In the calm one only the low drum is left, slower and
 *   further off, and the plucked pattern thins out too
 * - a rush of air that follows how fast the page is being scrolled
 */

const BEATS_A_MINUTE = 92
/** A quarter of a beat, which is the shortest note anything here plays. */
const STEP = 60 / BEATS_A_MINUTE / 4
const STEPS_A_BAR = 16
const BARS_A_CHORD = 2

type Chord = { low: number; held: readonly number[]; plucked: readonly number[] }

/** Each chord: the low note, the four held notes, and the notes the plucked pattern picks from. */
const chords: readonly Chord[] = [
  // D minor, with the ninth.
  {
    low: 73.42,
    held: [146.83, 174.61, 220, 329.63],
    plucked: [293.66, 349.23, 440, 523.25, 659.26],
  },
  // B flat major seventh.
  {
    low: 58.27,
    held: [116.54, 146.83, 174.61, 220],
    plucked: [233.08, 293.66, 349.23, 440, 587.33],
  },
  // F major, with the ninth.
  { low: 87.31, held: [174.61, 220, 261.63, 392], plucked: [261.63, 349.23, 392, 523.25, 698.46] },
  // C major, with the ninth.
  {
    low: 65.41,
    held: [130.81, 164.81, 196, 293.66],
    plucked: [261.63, 329.63, 392, 587.33, 659.26],
  },
]

/** Which steps of a bar the plucked pattern plays on, and which of the chord's notes each takes. */
const pattern: readonly number[] = [0, -1, 2, -1, 1, -1, -1, 3, -1, 2, -1, 4, -1, -1, 3, -1]

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Where the page has got to, as the music hears it. Each runs from 0 to 1. */
export type Stage = {
  /** How much of the music should be heard at all. */
  presence: number
  /** How far into the flight the camera is. */
  depth: number
  /** How fast the page is being scrolled. */
  rush: number
  /** How far into the fast stretch it is. */
  busy: number
  /** How far into the calm stretch it is. */
  calm: number
}

/**
 * A hand drum. Its skin has a lowest note, which starts a little sharp
 * and settles as the stroke dies, and quieter notes above that at the
 * uneven spacing a round skin rings at, which are gone sooner. On top is
 * the slap of the hand: a few hundredths of a second of noise.
 */
type Drum = {
  pitch: number
  /** How far above its pitch the stroke starts, as a multiple. */
  fall: number
  /** How long it rings, in seconds. */
  ring: number
  /** The notes above: each a multiple of the pitch, how loud, and how much of the ring it lasts. */
  over: readonly (readonly [number, number, number])[]
  hand: { band: number; level: number; length: number }
}

/** Tuned to the two notes all four chords can take: D, D an octave up, and A. */
const kit = {
  low: {
    pitch: 73.42,
    fall: 1.55,
    ring: 0.7,
    over: [
      [1.59, 0.3, 0.45],
      [2.3, 0.1, 0.3],
    ],
    hand: { band: 260, level: 1.2, length: 0.035 },
  },
  mid: {
    pitch: 146.83,
    fall: 1.22,
    ring: 0.36,
    over: [
      [1.59, 0.4, 0.55],
      [2.14, 0.2, 0.4],
    ],
    hand: { band: 850, level: 2.6, length: 0.026 },
  },
  high: {
    pitch: 220,
    fall: 1.14,
    ring: 0.22,
    over: [
      [1.59, 0.45, 0.6],
      [2.3, 0.28, 0.45],
      [2.92, 0.14, 0.3],
    ],
    hand: { band: 2300, level: 3.5, length: 0.02 },
  },
} satisfies Record<string, Drum>

/**
 * What each drum plays through one bar, as how hard each stroke is. The
 * low drum carries it, the middle one answers, and the high one fills in
 * round them off the beat.
 */
const groove = {
  low: [1, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0.9, 0, 0, 0, 0, 0],
  mid: [0, 0, 0.7, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0, 0.65, 0, 0.5, 0],
  high: [0, 0, 0, 0.6, 0, 0, 0, 0.5, 0, 0.35, 0, 0.6, 0, 0.45, 0, 0.7],
  shaker: [0.5, 0, 0.3, 0, 0.7, 0, 0.3, 0.2, 0.5, 0, 0.3, 0, 0.7, 0, 0.3, 0.25],
} as const

/** Every fourth bar ends with the drums running down from the highest to the lowest. */
const runDown: readonly (readonly [keyof typeof kit, number])[] = [
  ['high', 0.8],
  ['high', 0.6],
  ['mid', 0.85],
  ['low', 0.9],
]

export type Score = {
  /**
   * @param stage where the page has got to
   * @param level the music's loudness against the other sounds
   */
  set(stage: Stage, level: number): void
  /** Writes out every note due before the given time. Called on a timer while the music plays. */
  advance(until: number): void
  stop(): void
}

export function createScore(rig: Rig, startAt = rig.context.currentTime + 0.06): Score {
  const { context } = rig
  const state = { depth: 0, busy: 0, calm: 0, step: 0, time: startAt }
  const voices: AudioScheduledSourceNode[] = []

  // Everything goes through one level, and some of it on into a long, dark hall.
  const out = context.createGain()
  out.gain.value = 0
  out.connect(rig.output)

  const hall = context.createConvolver()
  hall.buffer = roomResponse(context, 4.2)
  const hallLevel = context.createGain()
  hallLevel.gain.value = 0.5
  hall.connect(hallLevel)
  hallLevel.connect(out)

  // The pad: four notes, each two slightly mistuned tones and a quieter one an octave up.
  const dull = context.createBiquadFilter()
  dull.type = 'lowpass'
  dull.Q.value = 0.7
  dull.frequency.value = 520
  const padLevel = context.createGain()
  padLevel.gain.value = 0.85
  dull.connect(padLevel)
  padLevel.connect(out)
  const padToHall = context.createGain()
  padToHall.gain.value = 0.7
  padLevel.connect(padToHall)
  padToHall.connect(hall)

  // The filter breathes a little on its own, so a held chord is never quite still.
  const breath = context.createOscillator()
  breath.frequency.value = 0.07
  const breathDepth = context.createGain()
  breathDepth.gain.value = 110
  breath.connect(breathDepth)
  breathDepth.connect(dull.frequency)
  voices.push(breath)

  const first = chords[0]!
  const held = first.held.map((pitch, index) => {
    const side = context.createStereoPanner()
    side.pan.value = index % 2 === 0 ? -0.35 : 0.35
    side.connect(dull)

    const tones = [
      { type: 'sawtooth', multiple: 1, detune: -7, level: 0.085 },
      { type: 'sawtooth', multiple: 1, detune: 7, level: 0.085 },
      { type: 'triangle', multiple: 2, detune: 3, level: 0.03 },
    ] as const

    return tones.map(({ type, multiple, detune, level }) => {
      const tone = context.createOscillator()
      tone.type = type
      tone.frequency.value = pitch * multiple
      tone.detune.value = detune
      const amount = context.createGain()
      amount.gain.value = level
      tone.connect(amount)
      amount.connect(side)
      voices.push(tone)
      return { tone, multiple }
    })
  })

  // The low note, with no hall on it, or it turns to mud.
  const low = context.createOscillator()
  low.frequency.value = first.low
  const lowLevel = context.createGain()
  lowLevel.gain.value = 0
  low.connect(lowLevel)
  lowLevel.connect(out)
  voices.push(low)

  // The plucked notes repeat a few times, further off each time.
  const plucks = context.createGain()
  plucks.gain.value = 1
  plucks.connect(out)
  const pluckToHall = context.createGain()
  pluckToHall.gain.value = 0.6
  plucks.connect(pluckToHall)
  pluckToHall.connect(hall)

  const echo = context.createDelay(1)
  echo.delayTime.value = STEP * 3
  const echoTone = context.createBiquadFilter()
  echoTone.type = 'lowpass'
  echoTone.frequency.value = 2600
  const again = context.createGain()
  again.gain.value = 0.42
  plucks.connect(echo)
  echo.connect(echoTone)
  echoTone.connect(again)
  again.connect(echo)
  const echoLevel = context.createGain()
  echoLevel.gain.value = 0.55
  echoTone.connect(echoLevel)
  echoLevel.connect(out)

  // The air: noise through a band that opens as the scroll speeds up.
  const air = context.createBufferSource()
  air.buffer = rig.noise
  air.loop = true
  const band = context.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 0.6
  band.frequency.value = 500
  const airLevel = context.createGain()
  airLevel.gain.value = 0
  air.connect(band)
  band.connect(airLevel)
  airLevel.connect(out)
  airLevel.connect(hall)
  voices.push(air)

  // The drums go out as they are, and a good deal of them into the hall
  // as well, a moment late, which is what makes the space sound big.
  const drums = context.createGain()
  drums.gain.value = 0.8
  drums.connect(out)
  const drumsToHall = context.createGain()
  drumsToHall.gain.value = 4.5
  const late = context.createDelay(0.1)
  late.delayTime.value = 0.028
  drums.connect(drumsToHall)
  drumsToHall.connect(late)
  late.connect(hall)

  for (const voice of voices) voice.start(startAt)

  const pluck = (pitch: number, time: number, level: number) => {
    const shape = context.createGain()
    shape.gain.setValueAtTime(0, time)
    shape.gain.linearRampToValueAtTime(level, time + 0.004)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + 0.55)
    shape.connect(plucks)

    for (const [multiple, amount] of [
      [1, 1],
      [2, 0.28],
    ] as const) {
      const tone = context.createOscillator()
      tone.type = multiple === 1 ? 'triangle' : 'sine'
      tone.frequency.value = pitch * multiple
      const part = context.createGain()
      part.gain.value = amount
      tone.connect(part)
      part.connect(shape)
      tone.start(time)
      tone.stop(time + 0.6)
      if (multiple === 1) tone.onended = () => shape.disconnect()
    }
  }

  /** One stroke on a drum, somewhere across the room. */
  const strike = (drum: Drum, time: number, level: number, across: number) => {
    const side = context.createStereoPanner()
    side.pan.value = across
    side.connect(drums)
    const shape = context.createGain()
    shape.gain.value = level
    shape.connect(side)

    for (const [multiple, amount, share] of [[1, 1, 1] as const, ...drum.over]) {
      const length = drum.ring * share
      const tone = context.createOscillator()
      tone.frequency.setValueAtTime(drum.pitch * multiple * drum.fall, time)
      tone.frequency.exponentialRampToValueAtTime(drum.pitch * multiple, time + 0.06)
      const part = context.createGain()
      part.gain.setValueAtTime(0, time)
      part.gain.linearRampToValueAtTime(amount, time + 0.003)
      part.gain.exponentialRampToValueAtTime(0.0001, time + length)
      tone.connect(part)
      part.connect(shape)
      tone.start(time)
      tone.stop(time + length + 0.02)
      // The lowest note is the last to stop.
      if (multiple === 1) tone.onended = () => side.disconnect()
    }

    const hand = context.createBufferSource()
    hand.buffer = rig.noise
    const skin = context.createBiquadFilter()
    skin.type = 'bandpass'
    skin.frequency.value = drum.hand.band
    skin.Q.value = 0.9
    const slap = context.createGain()
    slap.gain.setValueAtTime(drum.hand.level, time)
    slap.gain.exponentialRampToValueAtTime(0.0001, time + drum.hand.length)
    hand.connect(skin)
    skin.connect(slap)
    slap.connect(shape)
    hand.start(time, Math.random() * 0.9, drum.hand.length + 0.02)
  }

  /** A shake of seeds: noise that swells for a moment before it dies, where a stroke is there at once. */
  const shake = (time: number, level: number) => {
    const source = context.createBufferSource()
    source.buffer = rig.noise
    const high = context.createBiquadFilter()
    high.type = 'bandpass'
    high.frequency.value = 6200
    high.Q.value = 0.7
    const shape = context.createGain()
    shape.gain.setValueAtTime(0, time)
    shape.gain.linearRampToValueAtTime(level, time + 0.012)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + 0.08)
    const side = context.createStereoPanner()
    side.pan.value = 0.3
    source.connect(high)
    high.connect(shape)
    shape.connect(side)
    side.connect(drums)
    source.start(time, Math.random() * 0.9, 0.1)
    source.onended = () => side.disconnect()
  }

  const play = (step: number, time: number) => {
    const at = step % STEPS_A_BAR
    const bar = Math.floor(step / STEPS_A_BAR)
    const chord = chords[Math.floor(bar / BARS_A_CHORD) % chords.length]!

    // A new chord: every held note slides to its new place instead of jumping.
    if (step % (STEPS_A_BAR * BARS_A_CHORD) === 0) {
      for (const [index, tones] of held.entries()) {
        for (const { tone, multiple } of tones) {
          tone.frequency.setTargetAtTime(chord.held[index]! * multiple, time, 0.3)
        }
      }
      low.frequency.setTargetAtTime(chord.low, time, 0.18)
    }

    // In the calm stretch the pattern thins out.
    const plucking = smoothstep(0.22, 0.75, state.depth) * (1 - 0.5 * state.calm)
    const note = pattern[at]!
    if (note >= 0 && plucking > 0.02 && (state.calm < 0.5 || at % 4 === 0 || at === 7)) {
      // Every other bar it goes up an octave for the second half.
      const lift = bar % 2 === 1 && at >= 8 ? 2 : 1
      pluck(chord.plucked[note]! * lift, time, 0.14 * plucking)
    } else if (plucking <= 0.02 && (at === 0 || at === 10)) {
      // Away from the tunnel there is only the pad, and two soft notes a bar over it.
      pluck(chord.plucked[at === 0 ? 1 : 3]!, time, 0.06)
    }

    const drumming = smoothstep(0.5, 0.9, state.depth)
    if (drumming <= 0.02) return

    // Played by hand, so not quite on the grid: every second step comes a
    // little late, and no two strokes land at the same moment or weight.
    const when = () => time + (at % 2 === 1 ? STEP * 0.14 : 0) + Math.random() * 0.008
    const touch = () => (0.86 + Math.random() * 0.28) * drumming
    /** In the calm stretch only the low drum is left. */
    const lively = 1 - state.calm

    if (bar % 4 === 3 && at >= 12 && state.calm < 0.5) {
      const [name, weight] = runDown[at - 12]!
      strike(kit[name], when(), 0.55 * weight * touch(), (at - 13.5) * 0.25)
      return
    }

    // The low drum drops its middle stroke in the calm stretch, and plays the others softer.
    const deep = groove.low[at]! * (at === 6 ? lively : 1 - 0.2 * state.calm)
    if (deep > 0.02) strike(kit.low, when(), 0.6 * deep * touch(), 0)

    const answer = groove.mid[at]! * smoothstep(0.6, 0.95, state.depth) * lively
    if (answer > 0.02) strike(kit.mid, when(), 0.5 * answer * touch(), -0.3)

    // The high drum is only really let go in the fast stretch.
    const bright =
      groove.high[at]! * (0.35 + 0.65 * state.busy) * smoothstep(0.7, 1, state.depth) * lively
    if (bright > 0.02) strike(kit.high, when(), 0.42 * bright * touch(), 0.35)

    const shaken = groove.shaker[at]! * lively
    if (shaken > 0.02) shake(when(), 0.5 * shaken * touch())
  }

  return {
    set({ presence, depth, rush, busy, calm }, level) {
      const now = context.currentTime
      state.depth = depth
      state.busy = busy
      state.calm = calm
      out.gain.setTargetAtTime(presence * level, now, 0.45)
      // In the calm stretch the drum is heard more from the hall than from itself.
      drums.gain.setTargetAtTime(0.8 - 0.35 * calm, now, 0.5)
      drumsToHall.gain.setTargetAtTime(4.5 + 3 * calm, now, 0.5)
      dull.frequency.setTargetAtTime(520 + 2600 * depth ** 1.5, now, 0.6)
      lowLevel.gain.setTargetAtTime(0.12 * smoothstep(0.05, 0.5, depth), now, 0.6)
      band.frequency.setTargetAtTime(450 + 2400 * rush, now, 0.15)
      airLevel.gain.setTargetAtTime(0.12 * rush * (0.35 + 0.65 * depth), now, 0.2)
    },

    advance(until) {
      // Kept waiting a long time, as a hidden tab is, it picks up from now and does not play the gap.
      if (state.time < context.currentTime - 0.2) {
        const missed = Math.ceil((context.currentTime - state.time) / STEP)
        state.step += missed
        state.time += missed * STEP
      }
      while (state.time < until) {
        play(state.step, state.time)
        state.step += 1
        state.time += STEP
      }
    },

    stop() {
      const now = context.currentTime
      out.gain.cancelScheduledValues(now)
      out.gain.setTargetAtTime(0, now, 0.05)
      for (const voice of voices) voice.stop(now + 0.4)
      low.onended = () => {
        out.disconnect()
        again.disconnect()
        hallLevel.disconnect()
      }
    },
  }
}

// ---------------------------------------------------------------------------
// The live music: begun when the section comes into view with the sound on.

/** How far ahead of the clock notes are written out, in seconds. */
const AHEAD = 0.4

let playing: Score | undefined
let timer: number | undefined
let closing: number | undefined

function close() {
  playing?.stop()
  window.clearInterval(timer)
  playing = undefined
  timer = undefined
  closing = undefined
}

export const music = {
  /**
   * Call a few times a second, and once with a presence of 0 when the
   * music should stop. Starts it if it should be playing and is not, and
   * shuts it down once it has been silent a while.
   */
  update(stage: Stage) {
    const rig = sound.rig()
    const level = settings.get().musicLevel

    if (!rig || level <= 0 || stage.presence <= 0.002) {
      if (playing && closing === undefined) {
        playing.set({ ...stage, presence: 0, rush: 0 }, level)
        // Kept running in silence for a moment, in case it is wanted again straight away.
        closing = window.setTimeout(close, 2500)
      }
      return
    }

    if (closing !== undefined) {
      window.clearTimeout(closing)
      closing = undefined
    }

    if (!playing) {
      const score = createScore(rig)
      const { context } = rig
      score.advance(context.currentTime + AHEAD)
      timer = window.setInterval(() => score.advance(context.currentTime + AHEAD), 100)
      playing = score
    }

    playing.set(stage, level)
  },
}
