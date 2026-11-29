import { useSyncExternalStore } from 'react'

import { settings } from './settings'

/**
 * The scene's two sounds, made from scratch with the Web Audio API. There
 * are no audio files. A clink is a few pure tones at the uneven spacing
 * thick glass rings at, each dying away at its own rate, over a short
 * knock. The pulse is a low, overdriven tone that drops in pitch through
 * a ringing delay, after a beat of drawn breath.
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

/**
 * The spacing, loudness and length of the tones in one clink. Most of the
 * sound is in the lowest tone and its twin. The upper ones are quiet and
 * gone quickly, which keeps it from sounding thin.
 */
const partials = [
  { ratio: 1, level: 1, decay: 0.62 },
  // A twin of the lowest tone, a hair sharp. The two drift in and out of step, which is the shimmer.
  { ratio: 1.004, level: 0.6, decay: 0.55 },
  { ratio: 2.76, level: 0.2, decay: 0.2 },
  { ratio: 5.4, level: 0.05, decay: 0.07 },
] as const

/** Notes the pieces ring at. They are five notes of one scale, so any two struck together agree. */
export const notes = [784, 880, 1046.5, 1174.7, 1318.5, 1568, 1760] as const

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
export function roomResponse(context: BaseAudioContext, seconds: number) {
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
  voice.gain.value = (0.16 + 0.66 * strength) * level

  // Takes the fizz off the top. A harder strike is let through a little brighter.
  const warm = context.createBiquadFilter()
  warm.type = 'lowpass'
  warm.frequency.value = 4200 + 3800 * strength
  voice.connect(warm)

  const place = context.createStereoPanner()
  place.pan.value = Math.max(-0.85, Math.min(0.85, pan))
  warm.connect(place)
  place.connect(rig.output)

  const send = context.createGain()
  send.gain.value = 0.4
  place.connect(send)
  send.connect(rig.room)

  // No two strikes on the same piece sound quite alike.
  const drift = (Math.random() - 0.5) * 30
  let longest: OscillatorNode | undefined

  for (const [index, partial] of partials.entries()) {
    const tone = context.createOscillator()
    tone.frequency.value = pitch * partial.ratio
    tone.detune.value = drift + (Math.random() - 0.5) * 6

    // A harder strike brings out the upper tones, which is what makes it brighter.
    const peak = partial.level * (index < 2 ? 1 : 0.3 + 0.7 * strength)
    const length = partial.decay * (0.8 + Math.random() * 0.5)

    const envelope = context.createGain()
    envelope.gain.setValueAtTime(0, now)
    envelope.gain.linearRampToValueAtTime(peak, now + 0.003)
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + length)

    tone.connect(envelope)
    envelope.connect(voice)
    tone.start(now)
    tone.stop(now + length + 0.03)
    if (index === 0) longest = tone
  }

  // The knock: a short low tone an octave under, falling a little, that gives the strike its weight.
  const knock = context.createOscillator()
  knock.frequency.setValueAtTime(pitch * 0.5, now)
  knock.frequency.exponentialRampToValueAtTime(pitch * 0.36, now + 0.07)
  const knockLevel = context.createGain()
  knockLevel.gain.setValueAtTime(0, now)
  knockLevel.gain.linearRampToValueAtTime(0.55 + 0.35 * strength, now + 0.002)
  knockLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.085)
  knock.connect(knockLevel)
  knockLevel.connect(voice)
  knock.start(now)
  knock.stop(now + 0.1)

  // And the touch itself: a few thousandths of a second of noise, kept to the middle of the range.
  const touch = context.createBufferSource()
  touch.buffer = rig.noise
  const middle = context.createBiquadFilter()
  middle.type = 'bandpass'
  middle.frequency.value = Math.min(3200, pitch * 2.2)
  middle.Q.value = 0.8
  const touchLevel = context.createGain()
  touchLevel.gain.setValueAtTime(0.12 + 0.3 * strength, now)
  touchLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.012)
  touch.connect(middle)
  middle.connect(touchLevel)
  touchLevel.connect(voice)
  touch.start(now, Math.random() * 0.9, 0.02)

  if (longest) {
    longest.onended = () => {
      place.disconnect()
      send.disconnect()
    }
  }
}

/** A curve for overdriving a signal: gentle at 0, harsh and lopsided at 1. */
function overdrive(grit: number) {
  const curve = new Float32Array(1024)
  const push = 2 + grit * 26
  for (let i = 0; i < curve.length; i += 1) {
    const x = (i / (curve.length - 1)) * 2 - 1
    // Leaning one way adds the even overtones, which is the rasp in it.
    const lean = x + 0.22 * grit * (1 - x * x)
    curve[i] = Math.tanh(lean * push) * 0.9
  }
  return curve
}

/**
 * A level that is there at once and then dies away the way a struck thing
 * does: quickly at first, then for a long time. `settle` is how many
 * seconds it takes to fall to about a third.
 */
function dyingAway(peak: number, seconds: number, settle: number) {
  const curve = new Float32Array(256)
  for (let i = 0; i < curve.length; i += 1) {
    const at = (i / (curve.length - 1)) * seconds
    // The last tenth is faded right out, so it ends in silence and not a click.
    const closing = Math.min(1, (seconds - at) / (seconds * 0.1))
    curve[i] = peak * Math.exp(-at / settle) * closing
  }
  return curve
}

/**
 * The pulse on a click. A beat of indrawn breath, then a low, overdriven
 * tone that tears down in pitch through a delay tuned to ring with it,
 * rattling as it goes and dying away over about three seconds.
 *
 * @param grit how harsh, 0 to 1
 */
export function playPulse(rig: Rig, pan: number, level = 1, grit = 0.7) {
  const { context } = rig
  const start = context.currentTime
  /** The breath before it. Short enough that the click still feels answered at once. */
  const breath = 0.1
  const now = start + breath
  const length = 3

  const voice = context.createGain()
  voice.gain.value = 0.72 * level

  const place = context.createStereoPanner()
  place.pan.value = Math.max(-0.5, Math.min(0.5, pan * 0.5))
  voice.connect(place)
  place.connect(rig.output)

  const send = context.createGain()
  send.gain.value = 0.4
  place.connect(send)
  send.connect(rig.room)

  // The breath: noise rising fast and cut dead where the blast begins.
  const draw = context.createBufferSource()
  draw.buffer = rig.noise
  const rising = context.createBiquadFilter()
  rising.type = 'bandpass'
  rising.Q.value = 1.4
  rising.frequency.setValueAtTime(300, start)
  rising.frequency.exponentialRampToValueAtTime(2400, now)
  const drawLevel = context.createGain()
  drawLevel.gain.setValueAtTime(0.0001, start)
  drawLevel.gain.exponentialRampToValueAtTime(0.22, now)
  drawLevel.gain.setValueAtTime(0, now + 0.001)
  draw.connect(rising)
  rising.connect(drawLevel)
  drawLevel.connect(voice)
  draw.start(start)
  draw.stop(now + 0.01)

  /** The pitch of the whole thing: up at the start and a long way down. */
  const fall = (parameter: AudioParam, multiple: number) => {
    parameter.setValueAtTime(132 * multiple, now)
    parameter.exponentialRampToValueAtTime(80 * multiple, now + 0.35)
    parameter.exponentialRampToValueAtTime(50 * multiple, now + 1.8)
  }

  // Three raw tones into one overdriven stage. Two are a touch apart, which thickens them.
  const drive = context.createGain()
  drive.gain.value = 0.5 + grit * 0.9
  const shaper = context.createWaveShaper()
  shaper.curve = overdrive(grit)
  shaper.oversample = '4x'
  drive.connect(shaper)

  // The lopsided overdrive leaves the signal sitting off centre. This puts it back.
  const centred = context.createBiquadFilter()
  centred.type = 'highpass'
  centred.frequency.value = 24
  shaper.connect(centred)

  const sources: (OscillatorNode | AudioBufferSourceNode)[] = []
  for (const [type, multiple, amount] of [
    ['sawtooth', 1, 0.5],
    ['sawtooth', 1.007, 0.4],
    ['square', 0.5, 0.35],
  ] as const) {
    const tone = context.createOscillator()
    tone.type = type
    fall(tone.frequency, multiple)
    const amountOf = context.createGain()
    amountOf.gain.value = amount
    tone.connect(amountOf)
    amountOf.connect(drive)
    sources.push(tone)
  }

  // Crackle: a burst of noise pushed through the same stage, so it tears with the tone.
  const crackle = context.createBufferSource()
  crackle.buffer = rig.noise
  crackle.loop = true
  const crackleBand = context.createBiquadFilter()
  crackleBand.type = 'bandpass'
  crackleBand.frequency.value = 900
  crackleBand.Q.value = 0.7
  const crackleLevel = context.createGain()
  crackleLevel.gain.setValueAtTime(0.5 * grit, now)
  crackleLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.5)
  crackle.connect(crackleBand)
  crackleBand.connect(crackleLevel)
  crackleLevel.connect(drive)
  sources.push(crackle)

  // The ring: a short delay fed back into itself, kept in tune with the falling pitch.
  // This is what turns a buzz into a twang.
  const ring = context.createDelay(0.05)
  ring.delayTime.setValueAtTime(1 / 132, now)
  ring.delayTime.exponentialRampToValueAtTime(1 / 80, now + 0.35)
  ring.delayTime.exponentialRampToValueAtTime(1 / 50, now + 1.8)
  const again = context.createGain()
  again.gain.value = 0.62
  centred.connect(ring)
  ring.connect(again)
  again.connect(ring)

  // A filter that opens with the blast and closes as it sinks.
  const closing = context.createBiquadFilter()
  closing.type = 'lowpass'
  closing.Q.value = 1.2
  closing.frequency.setValueAtTime(2600 + 2200 * grit, now)
  closing.frequency.exponentialRampToValueAtTime(1000, now + 0.7)
  closing.frequency.exponentialRampToValueAtTime(240, now + length)
  const direct = context.createGain()
  direct.gain.value = 0.45
  centred.connect(direct)
  direct.connect(closing)
  ring.connect(closing)

  // The rattle: the level chopped a few dozen times a second, easing off as it fades.
  const rattled = context.createGain()
  rattled.gain.value = 1 - 0.3 * grit
  const rattle = context.createOscillator()
  rattle.type = 'sawtooth'
  rattle.frequency.setValueAtTime(46, now)
  rattle.frequency.exponentialRampToValueAtTime(19, now + 1.6)
  const rattleDepth = context.createGain()
  rattleDepth.gain.setValueAtTime(0.3 * grit, now)
  rattleDepth.gain.linearRampToValueAtTime(0, now + 2.4)
  rattle.connect(rattleDepth)
  rattleDepth.connect(rattled.gain)
  sources.push(rattle)
  closing.connect(rattled)

  // The shape of the whole blast: there at once, then a long time going.
  const shape = context.createGain()
  shape.gain.setValueAtTime(0, start)
  shape.gain.setValueCurveAtTime(dyingAway(0.46, length, 0.62), now, length)
  rattled.connect(shape)
  shape.connect(voice)

  // Underneath, clean: the weight of it, which the overdrive would otherwise thin out.
  const deep = context.createOscillator()
  fall(deep.frequency, 1)
  const deepLevel = context.createGain()
  deepLevel.gain.setValueAtTime(0, start)
  deepLevel.gain.setValueCurveAtTime(dyingAway(0.42, length, 0.5), now, length)
  deep.connect(deepLevel)
  deepLevel.connect(voice)
  sources.push(deep)

  for (const source of sources) {
    source.start(now)
    source.stop(now + length)
  }

  deep.onended = () => {
    again.disconnect()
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

function announce() {
  for (const listener of listeners) listener()
}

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
      // Anything showing whether the sound is on needs to know when it starts or is put to sleep.
      live.context.addEventListener('statechange', announce)
      announce()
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
    const tune = settings.get()
    if (tune.clinkLevel <= 0) return
    playClink(rig, strength, pitch * tune.clinkPitch, pan, tune.clinkLevel)
  },

  pulse(pan: number) {
    if (muted || settings.get().pulseLevel <= 0) return
    const rig = running()
    // Some browsers only allow sound once the finger has lifted. Keep it for a moment.
    if (!rig) pulseWaiting = { pan, at: Date.now() }
    else playPulse(rig, pan, settings.get().pulseLevel, settings.get().pulseGrit)
  },

  /** What to build a sound on, or nothing if sound is off or has not been allowed yet. */
  rig: running,

  isMuted: () => muted,

  setMuted(next: boolean) {
    muted = next
    try {
      window.localStorage.setItem(MUTED_KEY, next ? 'off' : 'on')
    } catch {
      // Storage is unavailable. The choice lasts until the page reloads.
    }
    applyLevel()
    announce()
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

/**
 * Where the sound stands: turned off by the visitor, on, or wanted but
 * still waiting for the click, tap or key press a browser asks for first.
 */
export type SoundState = 'off' | 'waiting' | 'on'

const soundState = (): SoundState =>
  muted ? 'off' : live && live.context.state === 'running' ? 'on' : 'waiting'

export function useSoundState() {
  return useSyncExternalStore(sound.subscribe, soundState, (): SoundState => 'waiting')
}
