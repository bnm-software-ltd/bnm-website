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
 * - a slow, soft beat once well inside, which stops again for the calm
 *   stretch, where the pattern thins out too
 * - a rush of air that follows how fast the page is being scrolled
 *
 * It also marks each project being shown: a breath of air and three
 * rising bells as the sheet comes to the camera, and the air falling
 * away with two bells coming down as it goes. The bells are notes of
 * whatever chord is sounding.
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

export type Score = {
  /**
   * Where things have got to. All three run from 0 to 1.
   *
   * @param presence how much of the music should be heard at all
   * @param depth how far into the flight the camera is
   * @param rush how fast the page is being scrolled
   * @param calm how far into the calm stretch it is
   * @param level the music's loudness against the other sounds
   */
  set(presence: number, depth: number, rush: number, calm: number, level: number): void
  /** Writes out every note due before the given time. Called on a timer while the music plays. */
  advance(until: number): void
  /**
   * The sound of a sheet coming to the camera, or of it going.
   *
   * @param side which way it goes off, -1 for left and 1 for right. Only the going uses it.
   */
  sheet(move: 'arrive' | 'depart', side: number): void
  stop(): void
}

export function createScore(rig: Rig, startAt = rig.context.currentTime + 0.06): Score {
  const { context } = rig
  const state = { depth: 0, calm: 0, step: 0, time: startAt }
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

  // The sounds that mark a sheet coming and going ring on in the hall more than anything else does.
  const marks = context.createGain()
  marks.gain.value = 1
  marks.connect(out)
  const markToHall = context.createGain()
  markToHall.gain.value = 0.9
  marks.connect(markToHall)
  markToHall.connect(hall)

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

  // A soft, low thump, more felt than heard.
  const beat = (time: number, level: number) => {
    const tone = context.createOscillator()
    tone.frequency.setValueAtTime(105, time)
    tone.frequency.exponentialRampToValueAtTime(46, time + 0.11)
    const shape = context.createGain()
    shape.gain.setValueAtTime(0, time)
    shape.gain.linearRampToValueAtTime(level, time + 0.006)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + 0.3)
    tone.connect(shape)
    shape.connect(out)
    tone.start(time)
    tone.stop(time + 0.32)
    tone.onended = () => shape.disconnect()
  }

  // A tick between the thumps: a few thousandths of a second of noise, right at the top.
  const tick = (time: number, level: number) => {
    const source = context.createBufferSource()
    source.buffer = rig.noise
    const high = context.createBiquadFilter()
    high.type = 'bandpass'
    high.frequency.value = 7200
    high.Q.value = 1.2
    const shape = context.createGain()
    shape.gain.setValueAtTime(level, time)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + 0.04)
    source.connect(high)
    high.connect(shape)
    shape.connect(out)
    source.start(time, Math.random() * 0.9, 0.05)
    source.onended = () => shape.disconnect()
  }

  // A small, clear bell: one tone, a fainter one an octave over it, and a trace higher still.
  const bell = (pitch: number, time: number, level: number, pan: number, ring: number) => {
    const shape = context.createGain()
    shape.gain.setValueAtTime(0, time)
    shape.gain.linearRampToValueAtTime(level, time + 0.012)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + ring)
    const side = context.createStereoPanner()
    side.pan.value = pan
    shape.connect(side)
    side.connect(marks)

    for (const [multiple, amount] of [
      [1, 1],
      [2, 0.22],
      [3.01, 0.05],
    ] as const) {
      const tone = context.createOscillator()
      tone.frequency.value = pitch * multiple
      const part = context.createGain()
      part.gain.value = amount
      tone.connect(part)
      part.connect(shape)
      tone.start(time)
      tone.stop(time + ring + 0.05)
      if (multiple === 1) tone.onended = () => side.disconnect()
    }
  }

  // A breath of air whose pitch rises or falls as it passes, and which can cross from one side to the other.
  const breathe = (
    time: number,
    pitch: [from: number, to: number],
    over: number,
    level: number,
    swell: number,
    pan: number,
  ) => {
    const source = context.createBufferSource()
    source.buffer = rig.noise
    source.loop = true
    const narrow = context.createBiquadFilter()
    narrow.type = 'bandpass'
    narrow.Q.value = 1.1
    narrow.frequency.setValueAtTime(pitch[0], time)
    narrow.frequency.exponentialRampToValueAtTime(pitch[1], time + over)
    const shape = context.createGain()
    shape.gain.setValueAtTime(0, time)
    shape.gain.linearRampToValueAtTime(level, time + swell)
    shape.gain.exponentialRampToValueAtTime(0.0001, time + over + 0.3)
    const side = context.createStereoPanner()
    side.pan.setValueAtTime(0, time)
    side.pan.linearRampToValueAtTime(pan, time + over)
    source.connect(narrow)
    narrow.connect(shape)
    shape.connect(side)
    side.connect(marks)
    source.start(time, Math.random() * 0.5)
    source.stop(time + over + 0.35)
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

    // In the calm stretch the pattern thins out and the beat stops.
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

    const beating = smoothstep(0.55, 0.95, state.depth) * (1 - state.calm)
    if (beating > 0.02) {
      if (at % 4 === 0) beat(time, 0.26 * beating)
      if (at % 4 === 2) tick(time, 0.05 * beating)
    }
  }

  return {
    set(presence, depth, rush, calm, level) {
      const now = context.currentTime
      state.depth = depth
      state.calm = calm
      out.gain.setTargetAtTime(presence * level, now, 0.45)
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

    sheet(move, side) {
      const now = context.currentTime + 0.03
      // The chord sounding now, which is a little behind the one being written out.
      const sounding = Math.max(0, state.step - Math.max(0, state.time - now) / STEP)
      const bar = Math.floor(sounding / STEPS_A_BAR)
      const notes = chords[Math.floor(bar / BARS_A_CHORD) % chords.length]!.plucked

      if (move === 'arrive') {
        // The air rises to meet it, and three bells climb to land as it settles.
        breathe(now, [320, 2600], 0.7, 0.13, 0.55, 0)
        bell(notes[1]! * 2, now + 0.4, 0.15, -0.25, 1.6)
        bell(notes[2]! * 2, now + 0.5, 0.16, 0.1, 1.7)
        bell(notes[4]! * 2, now + 0.62, 0.19, 0.3, 2.2)
      } else {
        // The air falls away to the side it leaves by, and two bells come down after it.
        breathe(now, [2300, 280], 0.6, 0.16, 0.07, side * 0.8)
        bell(notes[3]! * 2, now + 0.02, 0.15, side * 0.2, 1.3)
        bell(notes[1]! * 2, now + 0.17, 0.13, side * 0.5, 1.5)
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
   * Call a few times a second while the section is in view, and once with
   * a presence of 0 when it is not. Starts the music if it should be
   * playing and is not, and shuts it down once it has been silent a while.
   */
  update(presence: number, depth: number, rush: number, calm: number) {
    const rig = sound.rig()
    const level = settings.get().musicLevel

    if (!rig || level <= 0 || presence <= 0.002) {
      if (playing && closing === undefined) {
        playing.set(0, depth, 0, calm, level)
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

    playing.set(presence, depth, rush, calm, level)
  },

  /** Marks a sheet coming to the camera or going, if the music is playing. */
  sheet(move: 'arrive' | 'depart', side: number) {
    playing?.sheet(move, side)
  },
}
