import { useSyncExternalStore } from 'react'

import { settings } from './settings'

/**
 * The scene's two sounds, made from scratch with the Web Audio API. There
 * are no audio files. A clink is a few pure tones at the uneven spacing a
 * struck glass rings at, each dying away at its own rate. The pulse is a
 * low tone that swells and sinks, with a breath of filtered noise.
 *
 * A browser will not play anything until the visitor has clicked, tapped
 * or pressed a key, so the page is always silent until then.
 */

/** Everything a sound is built on: the context, where to send it, and a little reverb. */
export type Rig = {
  context: BaseAudioContext
  /** Sounds go here to be heard. */
  output: AudioNode
  /** And here as well, to ring on in the room. */
  room: AudioNode
  /** A second of white noise, for the tick of a strike and the air in the pulse. */
  noise: AudioBuffer
}

/** The spacing, loudness and length of the tones in one clink. */
const partials = [
  { ratio: 1, level: 1, decay: 0.52 },
  // A twin of the lowest tone, a hair sharp. The two drift in and out of step, which is the shimmer.
  { ratio: 1.005, level: 0.55, decay: 0.46 },
  { ratio: 2.32, level: 0.5, decay: 0.3 },
  { ratio: 4.25, level: 0.26, decay: 0.16 },
  { ratio: 6.63, level: 0.12, decay: 0.09 },
] as const

/** Notes the pieces ring at. They are five notes of one scale, so any two struck together agree. */
export const notes = [1318.5, 1568, 1760, 2093, 2349.3, 2637, 3136] as const

function whiteNoise(context: BaseAudioContext, seconds: number) {
  const buffer = context.createBuffer(
    1,
    Math.floor(context.sampleRate * seconds),
    context.sampleRate,
  )
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1
  return buffer
}

/** The sound of a small, soft room: noise that dies away, a little darker as it goes. */
function roomResponse(context: BaseAudioContext, seconds: number) {
  const length = Math.floor(context.sampleRate * seconds)
  const buffer = context.createBuffer(2, length, context.sampleRate)

  for (let channel = 0; channel < 2; channel += 1) {
    const samples = buffer.getChannelData(channel)
    let smoothed = 0
    for (let i = 0; i < length; i += 1) {
      const progress = i / length
      // The smoothing grows through the tail, which is what takes the top off it.
      const keep = 0.25 + progress * 0.6
      smoothed = smoothed * keep + (Math.random() * 2 - 1) * (1 - keep)
      samples[i] = smoothed * Math.pow(1 - progress, 2.6)
    }
  }

  return buffer
}

/** Builds the fixed part of the sound: a limiter on the way out, and the room. */
export function createRig(context: BaseAudioContext, level: number): Rig & { master: GainNode } {
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -12
  limiter.knee.value = 10
  limiter.ratio.value = 8
  limiter.attack.value = 0.003
  limiter.release.value = 0.25
  limiter.connect(context.destination)

  const master = context.createGain()
  master.gain.value = level
  master.connect(limiter)

  const reverb = context.createConvolver()
  reverb.buffer = roomResponse(context, 1.9)
  reverb.connect(master)

  const room = context.createGain()
  room.gain.value = 0.9
  room.connect(reverb)

  return { context, output: master, room, noise: whiteNoise(context, 1), master }
}

/**
 * One clink.
 *
 * @param strength how hard the strike was, 0 to 1
 * @param pitch the lowest tone, in hertz
 * @param pan where it is across the screen, -1 to 1
 */
export function playClink(rig: Rig, strength: number, pitch: number, pan: number, level = 1) {
  const { context } = rig
  const now = context.currentTime

  const voice = context.createGain()
  voice.gain.value = (0.14 + 0.62 * strength) * level

  const place = context.createStereoPanner()
  place.pan.value = Math.max(-0.85, Math.min(0.85, pan))
  voice.connect(place)
  place.connect(rig.output)

  const send = context.createGain()
  send.gain.value = 0.4
  place.connect(send)
  send.connect(rig.room)

  // No two strikes on the same piece sound quite alike.
  const drift = (Math.random() - 0.5) * 36
  let longest: OscillatorNode | undefined

  for (const [index, partial] of partials.entries()) {
    const tone = context.createOscillator()
    tone.frequency.value = pitch * partial.ratio
    tone.detune.value = drift + (Math.random() - 0.5) * 8

    // A harder strike brings out the upper tones, which is what makes it brighter.
    const peak = partial.level * (index < 2 ? 1 : 0.35 + 0.65 * strength)
    const length = partial.decay * (0.8 + Math.random() * 0.5)

    const envelope = context.createGain()
    envelope.gain.setValueAtTime(0, now)
    envelope.gain.linearRampToValueAtTime(peak, now + 0.002)
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + length)

    tone.connect(envelope)
    envelope.connect(voice)
    tone.start(now)
    tone.stop(now + length + 0.03)
    if (index === 0) longest = tone
  }

  // The tick of the strike itself: a few thousandths of a second of hiss.
  const tick = context.createBufferSource()
  tick.buffer = rig.noise
  const hiss = context.createBiquadFilter()
  hiss.type = 'highpass'
  hiss.frequency.value = 5200
  const tickLevel = context.createGain()
  tickLevel.gain.setValueAtTime(0.22 + 0.5 * strength, now)
  tickLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.014)
  tick.connect(hiss)
  hiss.connect(tickLevel)
  tickLevel.connect(voice)
  tick.start(now, Math.random() * 0.9, 0.02)

  if (longest) {
    longest.onended = () => {
      place.disconnect()
      send.disconnect()
    }
  }
}

/** The pulse on a click: a low swell that sinks away, throbbing a little as it goes. */
export function playPulse(rig: Rig, pan: number, level = 1) {
  const { context } = rig
  const now = context.currentTime
  const length = 1.5

  const voice = context.createGain()
  voice.gain.value = 0.85 * level

  // The throb: the level rocking a few times a second, settling as the sound fades.
  const throb = context.createOscillator()
  throb.frequency.setValueAtTime(9, now)
  throb.frequency.exponentialRampToValueAtTime(4.5, now + length)
  const depth = context.createGain()
  depth.gain.setValueAtTime(0.28 * level, now)
  depth.gain.linearRampToValueAtTime(0, now + length)
  throb.connect(depth)
  depth.connect(voice.gain)
  throb.start(now)
  throb.stop(now + length)

  const place = context.createStereoPanner()
  place.pan.value = Math.max(-0.5, Math.min(0.5, pan * 0.5))
  voice.connect(place)
  place.connect(rig.output)

  const send = context.createGain()
  send.gain.value = 0.22
  place.connect(send)
  send.connect(rig.room)

  /** A tone that rises quickly and then sinks a long way, which is the warp. */
  const sweep = (type: OscillatorType, multiple: number) => {
    const tone = context.createOscillator()
    tone.type = type
    tone.frequency.setValueAtTime(52 * multiple, now)
    tone.frequency.exponentialRampToValueAtTime(118 * multiple, now + 0.07)
    tone.frequency.exponentialRampToValueAtTime(34 * multiple, now + 0.95)
    tone.start(now)
    tone.stop(now + length)
    return tone
  }

  // The deep part. Felt more than heard, and missing altogether on a small speaker.
  const deep = sweep('sine', 1)
  const deepLevel = context.createGain()
  deepLevel.gain.setValueAtTime(0, now)
  deepLevel.gain.linearRampToValueAtTime(1, now + 0.022)
  deepLevel.gain.exponentialRampToValueAtTime(0.0001, now + length)
  deep.connect(deepLevel)
  deepLevel.connect(voice)

  // The same movement an octave up and softened, so a laptop or a phone still has something to play.
  const body = sweep('triangle', 2)
  const soften = context.createBiquadFilter()
  soften.type = 'lowpass'
  soften.frequency.value = 520
  const bodyLevel = context.createGain()
  bodyLevel.gain.setValueAtTime(0, now)
  bodyLevel.gain.linearRampToValueAtTime(0.42, now + 0.02)
  bodyLevel.gain.exponentialRampToValueAtTime(0.0001, now + 1.1)
  body.connect(soften)
  soften.connect(bodyLevel)
  bodyLevel.connect(voice)

  // A rougher tone under a filter that closes as it sinks. This is the part
  // that sounds like something winding down.
  const growl = sweep('sawtooth', 2)
  const closing = context.createBiquadFilter()
  closing.type = 'lowpass'
  closing.Q.value = 2.5
  closing.frequency.setValueAtTime(260, now)
  closing.frequency.exponentialRampToValueAtTime(1100, now + 0.08)
  closing.frequency.exponentialRampToValueAtTime(140, now + 0.9)
  const growlLevel = context.createGain()
  growlLevel.gain.setValueAtTime(0, now)
  growlLevel.gain.linearRampToValueAtTime(0.27, now + 0.025)
  growlLevel.gain.exponentialRampToValueAtTime(0.0001, now + 1.05)
  growl.connect(closing)
  closing.connect(growlLevel)
  growlLevel.connect(voice)

  // Air: noise through a narrow filter that slides down with the tone.
  const air = context.createBufferSource()
  air.buffer = rig.noise
  air.loop = true
  const band = context.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 0.9
  band.frequency.setValueAtTime(1500, now)
  band.frequency.exponentialRampToValueAtTime(200, now + 0.7)
  const airLevel = context.createGain()
  airLevel.gain.setValueAtTime(0, now)
  airLevel.gain.linearRampToValueAtTime(0.2, now + 0.03)
  airLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.9)
  air.connect(band)
  band.connect(airLevel)
  airLevel.connect(voice)
  air.start(now)
  air.stop(now + 1)

  deep.onended = () => {
    place.disconnect()
    send.disconnect()
  }
}

// ---------------------------------------------------------------------------
// The live sound: one context for the page, started by the first click.

const MUTED_KEY = 'scene-sound'
/** Clinks closer together than this are dropped, or a burst turns to a smear. */
const CLINK_GAP = 0.04
/** How long a pulse asked for before the sound was allowed will still be played. */
const PULSE_PATIENCE = 600

let live: (Rig & { master: GainNode }) | undefined
let muted = readMuted()
let lastClink = 0
let pulseWaiting: { pan: number; at: number } | undefined
const listeners = new Set<() => void>()

function readMuted() {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MUTED_KEY) === 'off'
  } catch {
    return false
  }
}

function running(): Rig | undefined {
  return live && live.context.state === 'running' && !muted ? live : undefined
}

function applyLevel() {
  if (!live) return
  const level = muted ? 0 : settings.get().volume
  live.master.gain.setTargetAtTime(level, live.context.currentTime, 0.03)
}

settings.subscribe(applyLevel)

function playWaitingPulse() {
  const waiting = pulseWaiting
  pulseWaiting = undefined
  if (waiting && Date.now() - waiting.at < PULSE_PATIENCE) sound.pulse(waiting.pan)
}

export const sound = {
  /**
   * Call from a click, tap or key press. The first call starts the sound;
   * later ones wake it if the browser has put it to sleep.
   */
  unlock() {
    if (typeof window === 'undefined') return

    if (!live) {
      try {
        live = createRig(new AudioContext(), muted ? 0 : settings.get().volume)
      } catch {
        // No audio on this device. The scene carries on in silence.
        return
      }
    }

    const context = live.context as AudioContext
    if (context.state === 'suspended') void context.resume().then(playWaitingPulse)
    else playWaitingPulse()
  },

  clink(strength: number, pitch: number, pan: number) {
    const rig = running()
    if (!rig) return
    if (rig.context.currentTime - lastClink < CLINK_GAP) return
    lastClink = rig.context.currentTime
    playClink(rig, strength, pitch, pan, settings.get().clinkLevel)
  },

  pulse(pan: number) {
    if (muted) return
    const rig = running()
    // Some browsers only allow sound once the finger has lifted. Keep it for a moment.
    if (!rig) pulseWaiting = { pan, at: Date.now() }
    else playPulse(rig, pan, settings.get().pulseLevel)
  },

  isMuted: () => muted,

  setMuted(next: boolean) {
    muted = next
    try {
      window.localStorage.setItem(MUTED_KEY, next ? 'off' : 'on')
    } catch {
      // Storage is unavailable. The choice lasts until the page reloads.
    }
    applyLevel()
    for (const listener of listeners) listener()
  },

  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

/** Whether the visitor has turned the sound off. */
export function useMuted() {
  return useSyncExternalStore(sound.subscribe, sound.isMuted, () => false)
}
