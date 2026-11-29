'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  AdditiveBlending,
  Color,
  Euler,
  InstancedBufferAttribute,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  Quaternion,
  SpriteMaterial,
  Vector2,
  Vector3,
  type BufferGeometry,
  type DirectionalLight,
  type Group,
  type InstancedMesh,
  type Mesh,
  type PerspectiveCamera,
  type PointLight,
  type ShaderMaterial,
  type Sprite,
} from 'three'

import {
  lacquers,
  MARK_DEPTH,
  MARK_HEIGHT,
  MARK_TILT,
  markGeometry,
  pieces,
  pieceSpecs,
  seeded,
  SHEET,
  sheetGeometry,
  type PieceFinish,
  type PieceShape,
} from '@/components/hero/geometry'
import { makeGlow } from '@/components/hero/glow'
import { moods, settings, useSettings, type Settings } from '@/components/hero/settings'
import type { WorkItem } from '@/content/home'
import { markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

import { paintArt } from './artwork'
import { flightSound, SCREENS, type Journey } from './journey'
import {
  centreAt,
  END,
  hallAt,
  hallLight,
  hole,
  insideMaterial,
  latticeAt,
  lightAt,
  mouth,
  mouthGeometry,
  mouthMaterial,
  pieceMaterial,
  RADIUS,
  sheetMaterial,
  TO_HALL,
  TO_LATTICE,
  uniforms,
  viewGeometry,
  wayOutGeometry,
  wayOutMaterial,
  widthAt,
} from './tunnel'

type Props = {
  journey: RefObject<Journey>
  /** The projects to show on the way through. */
  work: WorkItem[]
  paused: boolean
  onReady: () => void
  /** Told which project is being shown, by its place in the list, or -1 for none. */
  onShow: (index: number) => void
}

const FOV = 32
/** How wide the view opens in each stretch. Wide feels fast, and the hall is the narrowest. */
const FOV_MARBLE = 68
const FOV_LATTICE = 76
const FOV_HALL = 54
/** While a project is being shown the view closes in on it, less so on a tall screen. */
const FOV_SHOWING = 44
const FOV_SHOWING_TALL = 60

/**
 * The scroll, divided up, in screens. The mark turns once round. Before
 * it has finished it starts to tip its top towards the camera, the camera
 * closes in, and at CROSS it passes through the top.
 */
const screens = (count: number) => count / SCREENS
const TURN_TO = screens(1.87)
const TIP_FROM = screens(1.04)
const TIP_TO = screens(2.31)
const CROSS = screens(2.39)

/**
 * Then the flight: how far down the tunnel the camera is at each point
 * in the scroll. The hall is taken slowest.
 */
const flight: [number, number][] = [
  [2.39, 0],
  [5.3, TO_LATTICE],
  [8.2, TO_HALL],
  [13, END],
]
/** And the way out: backing away from the far mark, quickly at first and then settling. */
const OUT_FROM = 13
const OUT_TO = 14.3

/**
 * When each project is shown, from where in the scroll to where: one in
 * the marbling, one in the lattice and two in the hall. Over each the
 * camera closes on a sheet, holds it in the middle of the view, and lets
 * it go by.
 */
const SHOWINGS: [number, number][] = [
  [3.45, 5],
  [6, 7.55],
  [8.75, 10.2],
  [10.3, 11.7],
]
/** The share of a showing spent closing in, and where in it the letting go starts. */
const CLOSE_OVER = 0.3
const LET_GO_FROM = 0.72

/** Near the end of the hall the camera goes on through everything still flying, and leaves it behind. */
const LEAVE_FROM = 11.55
const LEAVE_TO = 12.3
/** Then, in the empty hall, it turns round to back out. */
const ROUND_FROM = 12.3
const ROUND_TO = 12.95

/** How fast the wall streams past with the page still, in scene units a second, by stretch. */
const CRUISE_MARBLE = 9
const CRUISE_LATTICE = 17
const CRUISE_HALL = 2.6

/** The same two materials as the mark in the hero: a face that gives off its own off-white, and lit edges. */
const markMaterials = [
  new MeshStandardMaterial({
    color: '#000000',
    roughness: 1,
    metalness: 0,
    emissive: palette.fore,
    emissiveIntensity: 1,
  }),
  new MeshStandardMaterial({ color: '#a6a6a6', roughness: 0.5, metalness: 0 }),
]

const glowMaterial = new SpriteMaterial({
  map: makeGlow(),
  blending: AdditiveBlending,
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  opacity: 0,
})

const moodColours = moods.map(
  ({ colours }) => [new Color(colours[0]), new Color(colours[1])] as const,
)

const smooth = (t: number) => {
  const x = MathUtils.clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/** How far down the tunnel the camera is, for a place in the scroll. Past END it is out and backing away. */
function travelAt(progress: number, pull: number) {
  const at = progress * SCREENS
  const [start] = flight[0]!
  if (at <= start) return 0

  for (let index = 1; index < flight.length; index += 1) {
    const [from, near] = flight[index - 1]!
    const [to, far] = flight[index]!
    if (at <= to) return near + ((far - near) * (at - from)) / (to - from)
  }

  const out = MathUtils.clamp((at - OUT_FROM) / (OUT_TO - OUT_FROM), 0, 1)
  return END + pull * (1 - (1 - out) ** 2)
}

// ---------------------------------------------------------------------------
// What flies through the tunnel with the camera.
//
// The pieces are the hero's own, in whatever shape and finish it is set
// to, a good deal smaller. Each has a place ahead of the camera and never
// keeps to it: it circles the middle of the tunnel, swings in towards it
// and out to the wall, runs on ahead and drops back, and when the page
// moves quickly it is slow to follow, as anything with weight would be.
//
// Among them are the sheets, one for each project, which are larger and
// carry the project on their front. One at a time a sheet comes back to
// the camera, turns to face it and is held there, and is then let go by.
//
// Nothing is ever made to appear or vanish. Everything flies in past the
// camera from behind it as it enters. A sheet that has been shown goes by
// to one side. Near the end of the hall the camera goes on through the
// pieces that are left, and by the time it turns round to leave they are
// a long way back down the tunnel and out of sight.

/** The pieces' size against their size in the hero. */
const PIECE_SIZE = 0.46
const PIECES = 48
const PIECES_NARROW = 24
/** How far the camera travels while a piece flies in to its place. */
const ARRIVE_OVER = 14
/** How near the camera a piece may come before it is eased aside. */
const CLEAR = 1.5
/** How near the pointer's line of sight a piece has to be to shy from it. */
const SHY = 1.5
/** The most a piece falls behind its place when the page is moving quickly. */
const SLACK = 1.8
/** How wide a way is kept clear between the camera and a sheet it is showing. */
const ASIDE = 1.9

/** What the scene remembers about each piece from one frame to the next. */
const MEMORY = 10
const PUSH = 0
const SPEED = 3
const TURN = 6
const TRAILING = 9

/** How each finish behaves in the tunnel: how strongly it mirrors, how far it is rubbed back, how pale it is. */
const looks: Record<PieceFinish, [number, number, number]> = {
  gloss: [1, 0, 0],
  glossSoft: [0.85, 0.5, 0],
  glossSofter: [0.7, 1, 0],
  chrome: [1.5, 0, 0.5],
  satin: [0.8, 0.8, 0.25],
  matteLight: [0.06, 1, 0.8],
  matteDark: [0.06, 1, 0.3],
}

/** What a piece and a sheet have in common: a place ahead of the camera and a way of wandering round it. */
type Flyer = {
  /** Its place in the scene's memory. */
  id: number
  /** Where round the middle line it starts, and how fast it circles, either way. */
  lane: number
  drift: number
  /** How far out towards the wall it keeps, 0 to 1. */
  out: number
  /** How far ahead of the camera its place is. */
  ahead: number
  /** How far down the tunnel the camera is when it sets off to fly in. */
  arrives: number
  /** How quickly each part of its wandering comes and goes. */
  rates: [number, number, number, number]
  phase: number
  spin: [number, number, number]
  /** How quickly it catches up when the camera moves on. */
  keeps: number
}

type Floater = Flyer & {
  scale: number
  /** Its turn, 0 first and 1 last, to be left behind at the end. The nearest go first. */
  order: number
}

type Sheet = Flyer & {
  /** Which way it goes by once it has been shown. */
  side: 1 | -1
  material: ShaderMaterial
}

type FloaterSet = {
  shape: PieceShape
  geometry: BufferGeometry
  items: Floater[]
}

const TURN_ROUND = Math.PI * 2

function dealFloaters(shape: Settings['shape'], finish: Settings['finish'], narrow: boolean) {
  const random = seeded(53)
  const count = narrow ? PIECES_NARROW : PIECES

  const floaters = Array.from({ length: count }, (_, id): Floater => {
    const spec = pieceSpecs[id % pieceSpecs.length]!
    return {
      id,
      scale: spec.scale * PIECE_SIZE,
      lane: random() * TURN_ROUND,
      drift: (random() < 0.5 ? -1 : 1) * (0.12 + 0.3 * random()),
      // Mostly towards the outside of the tunnel.
      out: 0.3 + 0.45 * Math.sqrt(random()),
      ahead: 3.8 + 10.5 * random() ** 0.9,
      arrives: 3 + (id / count) * 17,
      rates: [
        0.45 + 0.5 * random(),
        0.9 + 0.6 * random(),
        0.3 + 0.35 * random(),
        0.35 + 0.4 * random(),
      ],
      phase: random() * TURN_ROUND,
      spin: [(random() - 0.5) * 1.3, (random() - 0.5) * 1.3, (random() - 0.5) * 0.8],
      keeps: 1.4 + 2.4 * random(),
      order: 0,
    }
  })

  const ranked = [...floaters].sort((a, b) => a.ahead - b.ahead)
  for (const [rank, floater] of ranked.entries()) floater.order = rank / Math.max(1, count - 1)

  const byShape = new Map<PieceShape, { items: Floater[]; looks: number[] }>()
  for (const floater of floaters) {
    const spec = pieceSpecs[floater.id % pieceSpecs.length]!
    const ownShape = shape === 'mixed' ? spec.shape : shape
    const ownFinish =
      finish === 'mixed'
        ? spec.finish
        : finish === 'lacquer'
          ? lacquers[floater.id % lacquers.length]!
          : finish

    const set = byShape.get(ownShape) ?? { items: [], looks: [] }
    set.items.push(floater)
    set.looks.push(...looks[ownFinish])
    byShape.set(ownShape, set)
  }

  return [...byShape].map(([ownShape, set]): FloaterSet => {
    // A copy, so the hero's own geometry is left exactly as it was.
    const geometry = pieces[ownShape].geometry.clone()
    geometry.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(set.looks), 3))
    return { shape: ownShape, geometry, items: set.items }
  })
}

/** One sheet for each project there is a showing for. They keep nearer the middle than the pieces, and turn more slowly. */
function dealSheets(work: WorkItem[]) {
  const random = seeded(71)
  return work.slice(0, SHOWINGS.length).map((item, id): Sheet => ({
    id,
    lane: (id / SHOWINGS.length + 0.1 * random()) * TURN_ROUND,
    drift: (id % 2 === 0 ? 1 : -1) * (0.08 + 0.08 * random()),
    out: 0.24 + 0.08 * random(),
    // In the order they are shown in, the first of them nearest.
    ahead: 7 + id * 2.2,
    arrives: 1.5 + id * 2.2,
    rates: [
      0.2 + 0.15 * random(),
      0.5 + 0.3 * random(),
      0.16 + 0.14 * random(),
      0.18 + 0.16 * random(),
    ],
    phase: random() * TURN_ROUND,
    spin: [(random() - 0.5) * 0.5, (random() - 0.5) * 0.6, (random() - 0.5) * 0.3],
    keeps: 1.6 + random(),
    side: id % 2 === 0 ? 1 : -1,
    material: sheetMaterial(paintArt(item.art)),
  }))
}

export default function PassageScene({ journey, work, paused, onReady, onShow }: Props) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={paused ? 'never' : 'always'}
      camera={{ fov: FOV, near: 0.02, far: 200, position: [0, 0, 12] }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        toneMapping: NeutralToneMapping,
      }}
    >
      <color attach="background" args={[palette.ground]} />
      <Flight journey={journey} work={work} onShow={onShow} />
      <Ready onReady={onReady} />
    </Canvas>
  )
}

const mouthCentre = new Vector3(...mouth.centre)
/** Where the far mark sits in the tunnel's space: its opening on the middle line, its back at the last plane. */
const farMark = new Vector3(hole.centre[0], hole.centre[1], END + MARK_DEPTH / 2 - hole.inset)
/** How far past the last plane the front of the far mark is. */
const FAR_FACE = MARK_DEPTH - hole.inset

const offset = new Vector3()
const place = new Vector3()
const target = new Vector3()
const eye = new Vector3()
const sight = new Vector3()
const apart = new Vector3()
const middle = new Vector2()
const dummy = new Object3D()
const glowColour = new Color()
const toTunnel = new Matrix4()
/** The camera's own directions in the tunnel's space: where it looks, its right and its up. */
const gaze = new Vector3()
const sideways = new Vector3()
const upright = new Vector3()
/** And how it is turned there, which is how a sheet is turned to face it. */
const facing = new Quaternion()
const tubeTurn = new Quaternion()
const turned = new Quaternion()
const held = new Vector3()
const letGo = new Vector3()
const euler = new Euler()

/** How wide the mark is, which is what has to fit across a narrow screen. */
const MARK_WIDTH = (markSize.width / markSize.height) * MARK_HEIGHT

type FlightProps = Pick<Props, 'journey' | 'work' | 'onShow'>

function Flight({ journey, work, onShow }: FlightProps) {
  const mark = useRef<Group>(null)
  const body = useRef<Mesh>(null)
  const frame = useRef<Group>(null)
  const opening = useRef<Mesh>(null)
  const view = useRef<Mesh>(null)
  const far = useRef<Group>(null)
  const wayOut = useRef<Mesh>(null)
  const glow = useRef<Sprite>(null)
  const spill = useRef<PointLight>(null)
  const farKey = useRef<DirectionalLight>(null)
  const farSpill = useRef<PointLight>(null)
  const rims = useRef<(DirectionalLight | null)[]>([])
  const meshes = useRef<(InstancedMesh | null)[]>([])
  const sheetMeshes = useRef<(Mesh | null)[]>([])

  const tune = useSettings()
  // A narrow screen is mostly a phone, and gets half as many.
  const narrow = useThree((three) => three.size.width / three.size.height < 0.8)
  const sets = useMemo(
    () => dealFloaters(tune.shape, tune.finish, narrow),
    [tune.shape, tune.finish, narrow],
  )
  useEffect(() => () => sets.forEach((set) => set.geometry.dispose()), [sets])

  const sheets = useMemo(() => dealSheets(work), [work])
  useEffect(
    () => () => {
      for (const sheet of sheets) {
        sheet.material.uniforms.uArt?.value.dispose()
        sheet.material.dispose()
      }
    },
    [sheets],
  )

  /** For each piece and each sheet: how far it has been pushed off its place, how fast it is still going, how it has turned, and where it trails the camera. */
  const pieceMemory = useRef(new Float32Array(PIECES * MEMORY))
  const sheetMemory = useRef(new Float32Array(SHOWINGS.length * MEMORY))

  const state = useRef({
    clock: 0,
    progress: 0,
    enter: 0,
    target: 0,
    flow: 0,
    surge: 0,
    rush: 0,
    steerX: 0,
    steerY: 0,
    handled: 0,
    scattered: 0,
    showing: -1,
  })

  useFrame(({ camera, size, viewport }, delta) => {
    const s = state.current
    const logo = mark.current
    const tube = frame.current
    if (!logo || !tube) return

    const step = Math.min(delta, 1 / 20)
    s.clock += step
    const clock = s.clock
    const { current } = journey

    // How fast the page is being scrolled, for the sound.
    const moved = (Math.abs(current.progress - s.target) * SCREENS) / step
    s.target = current.progress
    s.rush = MathUtils.lerp(s.rush, Math.min(1, moved / 2.4), 1 - Math.exp(-step * 5))

    // The scene follows the scroll a moment behind, which takes the steps out of a mouse wheel.
    const follow = 1 - Math.exp(-step * 7)
    s.progress = MathUtils.lerp(s.progress, current.progress, follow)
    s.enter = MathUtils.lerp(s.enter, current.enter, follow)
    const p = s.progress
    /** The same, in screens. */
    const at = p * SCREENS

    const pressed = current.presses !== s.handled
    if (pressed) {
      s.handled = current.presses
      s.surge = 1
    }
    s.surge *= Math.exp(-step * 2.2)

    const steer = 1 - Math.exp(-step * 3)
    s.steerX = MathUtils.lerp(s.steerX, current.active ? current.x : 0, steer)
    s.steerY = MathUtils.lerp(s.steerY, current.active ? current.y : 0, steer)

    const aspect = size.width / size.height
    // Far enough back that the mark has room to turn, on a tall screen as on a wide one.
    const distance = Math.max(10.4, (MARK_WIDTH * 2.8) / aspect)

    const turnedRound = smooth(p / TURN_TO)
    const tipped = smooth((p - TIP_FROM) / (TIP_TO - TIP_FROM))
    const closing = MathUtils.clamp((p - TIP_FROM) / (CROSS - TIP_FROM), 0, 1)
    /** How far the camera is from the top of the mark. It closes slowly, then all at once. */
    const gap = distance * (1.12 - 0.12 * turnedRound) * (1 - closing ** 3)
    const entered = p >= CROSS || gap < 0.04

    // The mark. It starts as it hangs in the hero and goes once round, ending face on.
    const yaw = MathUtils.lerp(MARK_TILT.y - (1 - s.enter) * 0.7, Math.PI * 2, turnedRound)
    const pitch = MathUtils.lerp(MARK_TILT.x, Math.PI / 2, tipped)
    logo.rotation.set(pitch, yaw, 0)

    // As it tips, it is moved so the middle of its top comes to the middle of the view.
    offset.copy(mouthCentre).applyEuler(logo.rotation)
    logo.position.copy(offset).multiplyScalar(-tipped)
    logo.position.y += Math.sin(clock * 0.7) * 0.035 * (1 - tipped) - (1 - s.enter) * 0.8
    logo.scale.setScalar(0.86 + 0.14 * s.enter)
    logo.updateWorldMatrix(true, true)

    toTunnel.copy(tube.matrixWorld).invert()
    uniforms.uToTunnel.value.copy(toTunnel)

    const lens = camera as PerspectiveCamera
    /** How far it backs away once it is out: to where the far mark sits as the first one did. */
    const pull = FAR_FACE + distance
    const travelled = entered ? travelAt(p, pull) : 0
    // A hair past the last plane before it counts as out, so the opening fills the view when it does.
    const outside = travelled > END + 0.05
    const out = outside ? (travelled - END) / pull : 0
    /** Where the camera is along the tunnel, which stops at the far end. */
    const along = Math.min(travelled, END)

    const lined = latticeAt(along)
    const calm = hallAt(along)
    const depth = entered ? smooth(along / 22) : 0

    // Which project is being shown, if any, and how fully: 0 on the way to it and from it, 1 while it is held.
    let showing = 0
    let shown = -1
    if (entered && !outside) {
      for (let index = 0; index < sheets.length; index += 1) {
        const [from, to] = SHOWINGS[index]!
        const through = (at - from) / (to - from)
        const amount =
          smooth(through / CLOSE_OVER) * (1 - smooth((through - LET_GO_FROM) / (1 - LET_GO_FROM)))
        if (amount > showing) {
          showing = amount
          shown = index
        }
      }
    }
    const announced = showing > 0.5 ? shown : -1
    if (announced !== s.showing) {
      s.showing = announced
      onShow(announced)
    }

    /** How far the camera has got in going on through the pieces, and in turning round after that. */
    const leaving = entered ? MathUtils.clamp((at - LEAVE_FROM) / (LEAVE_TO - LEAVE_FROM), 0, 1) : 0
    const round = smooth((at - ROUND_FROM) / (ROUND_TO - ROUND_FROM))

    // A sheet being shown is held far enough off to sit well inside the view, whatever shape the screen is.
    const close = MathUtils.clamp(
      MathUtils.mapLinear(aspect, 0.7, 1.3, FOV_SHOWING_TALL, FOV_SHOWING),
      FOV_SHOWING,
      FOV_SHOWING_TALL,
    )
    const closeHalf = Math.tan(MathUtils.degToRad(close) / 2)
    const heldAt = Math.max(
      SHEET.height / (2 * closeHalf * 0.46),
      SHEET.width / (2 * closeHalf * aspect * 0.82),
    )

    let fov = FOV

    if (outside) {
      // Backing straight out of the opening, looking back down the hall,
      // then drifting across to face the whole mark.
      const across = smooth(out * 1.6)
      tube.localToWorld(place.set(farMark.x * across, farMark.y * across, travelled))
      target.set(0, 0, END - 7).lerp(farMark, across)
      tube.localToWorld(target)

      lens.position.copy(place)
      lens.up.set(0, 1, 0)
      lens.lookAt(target)
      fov = MathUtils.lerp(FOV_HALL, FOV, smooth(out * 2.5))
    } else if (entered) {
      // Down the middle of the tube, wherever that has wandered to. The
      // pointer steers a little way off it, until the camera starts to turn.
      const reach = RADIUS * 0.34 * smooth(along / 8) * (1 - smooth((at - ROUND_FROM + 0.5) / 0.5))
      centreAt(along, middle)
      place.set(middle.x, middle.y, along)

      // Looking at where the tube goes next. At the end of the hall that
      // heading is swung right round, to look back the way it came.
      centreAt(along + 7, middle)
      const headX = middle.x - place.x
      const headY = (middle.y - place.y) * (1 - round)
      const swing = Math.PI * round
      target.set(
        place.x + headX * Math.cos(swing) + 7 * Math.sin(swing),
        place.y + headY,
        place.z + 7 * Math.cos(swing) - headX * Math.sin(swing),
      )

      tube.localToWorld(place)
      tube.localToWorld(target)
      place.x += s.steerX * reach
      place.y += s.steerY * reach
      target.x += s.steerX * reach * 0.4
      target.y += s.steerY * reach * 0.4

      lens.position.copy(place)
      lens.up.set(0, 1, 0)
      lens.lookAt(target)
      // A slow roll, and a lean into the pointer. Less of both while something
      // is being shown, and neither in the hall, which is level.
      const loose = depth * (1 - calm) * (1 - 0.7 * showing)
      lens.rotateZ(Math.sin(clock * 0.23) * 0.1 * loose - s.steerX * 0.12 * loose)

      const wide = FOV_MARBLE + (FOV_LATTICE - FOV_MARBLE) * lined + (FOV_HALL - FOV_MARBLE) * calm
      fov = MathUtils.lerp(FOV, wide, smooth((along - 0.5) / 13))
      fov = MathUtils.lerp(fov, close, showing) + s.surge * 9 * (1 - calm) * (1 - showing)
    } else {
      // Before it goes in, the camera only ever closes along one line. The pointer shifts it a little for depth.
      const drift = 1 - closing
      lens.position.set(s.steerX * 0.7 * drift, s.steerY * 0.45 * drift, gap)
      lens.up.set(0, 1, 0)
      lens.lookAt(0, 0, 0)
    }

    if (Math.abs(lens.fov - fov) > 0.01) {
      lens.fov = fov
      lens.updateProjectionMatrix()
    }
    lens.updateMatrixWorld()

    // The wall keeps streaming past with the page still, at each stretch's
    // own pace, and eases off while something is being shown.
    const cruise =
      CRUISE_MARBLE * (0.3 + 0.7 * depth) * (1 - lined - calm) +
      CRUISE_LATTICE * lined +
      CRUISE_HALL * calm
    s.flow += step * (cruise * (1 - 0.45 * showing) + s.surge * 46 * (1 - calm))
    uniforms.uTime.value = clock
    uniforms.uFlow.value = s.flow
    uniforms.uDepth.value = depth
    uniforms.uSurge.value = s.surge * (1 - 0.6 * calm)
    uniforms.uHush.value = showing
    uniforms.uPixel.value =
      (2 * Math.tan(MathUtils.degToRad(fov) / 2)) / (size.height * viewport.dpr)
    // Once the camera is well back, the light in the opening goes out and the mark is only the mark.
    const fade = outside ? 1 - smooth((out - 0.5) / 0.45) : 1
    uniforms.uFade.value = fade

    if (body.current) body.current.visible = !entered
    if (opening.current) opening.current.visible = !entered
    if (view.current) {
      // The sheet the inside of the tunnel is drawn on goes wherever the camera does.
      view.current.visible = entered && !outside
      view.current.position.copy(lens.position)
      view.current.quaternion.copy(lens.quaternion)
    }
    if (far.current) far.current.visible = outside
    if (wayOut.current) wayOut.current.visible = outside

    // Light pours out of the top once it starts to tip, in whatever colour the tunnel is passing.
    lightAt(clock * 0.03 + 0.3, glowColour)
    const pouring = entered ? 0 : tipped
    if (glow.current) {
      glowMaterial.color.copy(glowColour)
      glowMaterial.opacity = pouring * 0.55 * smooth((gap - 0.4) / 2)
      glow.current.visible = glowMaterial.opacity > 0.002
    }
    if (spill.current) {
      spill.current.color.copy(glowColour)
      spill.current.intensity = pouring * 4
    }

    // On the way out the far mark is lit from the camera's side, and the hall's light spills from its opening.
    if (farKey.current) farKey.current.intensity = outside ? 2.2 : 0
    if (farSpill.current) farSpill.current.intensity = outside ? 2.4 * fade : 0

    // The two coloured lights behind the mark, moving on a pair with each click as they do in the hero.
    const pair =
      moodColours[(Math.max(0, Math.round(settings.get().mood)) + current.presses) % moods.length]!
    const blend = 1 - Math.exp(-step * 4)
    for (const [index, rim] of rims.current.entries()) {
      if (!rim) continue
      rim.color.lerp(pair[index]!, blend)
      // They fall on the far mark from in front, where they need to be much gentler.
      rim.intensity = outside ? 0.4 : 1.6
    }

    // Everything that flies is placed in the tunnel's own space. These are
    // the camera's place and directions there, and the pointer's line of sight.
    eye.copy(lens.position).applyMatrix4(toTunnel)
    facing.copy(tube.getWorldQuaternion(tubeTurn)).invert().multiply(lens.quaternion)
    gaze.set(0, 0, -1).applyQuaternion(facing)
    sideways.set(1, 0, 0).applyQuaternion(facing)
    upright.set(0, 1, 0).applyQuaternion(facing)
    sight
      .set(current.x, current.y, 0.5)
      .unproject(lens)
      .sub(lens.position)
      .normalize()
      .transformDirection(toTunnel)
    const scatter = pressed && entered

    // By the time the camera turns round the pieces are all far behind it, and they are not drawn after that.
    const flying = entered && !outside && leaving < 1
    /** A wave that runs back through everything, so near and far do not move as one. */
    const wave = (ahead: number) => 0.7 * Math.sin(clock * 0.43 - ahead * 0.55)

    const memory = pieceMemory.current
    for (const [index, set] of sets.entries()) {
      const mesh = meshes.current[index]
      if (!mesh) continue
      mesh.visible = flying
      if (!flying) continue

      for (const [slot, piece] of set.items.entries()) {
        const mine = piece.id * MEMORY

        // It follows the camera, but not at once.
        let trailing = memory[mine + TRAILING]!
        trailing += (along - trailing) * (1 - Math.exp(-step * piece.keeps))
        memory[mine + TRAILING] = trailing
        const behind = SLACK * Math.tanh((along - trailing) / SLACK)

        // Its wandering: round the middle of the tunnel, in and out, on ahead and back.
        const a = Math.sin(clock * piece.rates[0] + piece.phase)
        const b = Math.sin(clock * piece.rates[1] + piece.phase * 1.7)
        const c = Math.sin(clock * piece.rates[2] + piece.phase * 2.3)
        const d = Math.sin(clock * piece.rates[3] + piece.phase * 0.6)
        const lane = piece.lane + clock * piece.drift + 0.8 * a + 0.3 * b
        let breadth = MathUtils.clamp(piece.out + 0.27 * c + 0.1 * b, 0.08, 0.9)
        let ahead = piece.ahead + 1.5 * d + wave(piece.ahead) - behind

        // At the end the camera goes on through them, nearest first. Each
        // swings wide of it as it goes by, and is then left far behind.
        const gone = leaving > 0 ? smooth(leaving * 1.45 - piece.order * 0.45) : 0
        if (gone > 0) {
          const past = smooth(gone / 0.55)
          const dropped = Math.max(0, (gone - 0.45) / 0.55)
          ahead = MathUtils.lerp(ahead, -3.5, past) - 70 * dropped * dropped
          breadth = Math.max(breadth, 0.62 * Math.sqrt(Math.sin(Math.PI * past)))
        }

        let z = along + ahead
        centreAt(z, middle)
        const width = widthAt(z)
        let x = middle.x + Math.cos(lane) * breadth * width
        // The hall is not as tall as it is wide.
        let y = middle.y + Math.sin(lane) * breadth * width * (0.8 - 0.14 * hallAt(z))

        // On the way in it starts behind the camera and out to one side,
        // and flies forward past it to that place, quickly and then settling.
        const arriving = MathUtils.clamp((travelled - piece.arrives) / ARRIVE_OVER, 0, 1)
        if (arriving < 1) {
          const settled = 1 - (1 - arriving) ** 3
          x = MathUtils.lerp(eye.x + Math.cos(lane) * 1.7, x, settled)
          y = MathUtils.lerp(eye.y + Math.sin(lane) * 1.36, y, settled)
          z = MathUtils.lerp(eye.z - 3.5, z, settled)
        }

        // While a sheet is being shown, nothing is left between it and the camera, or crowding it.
        if (showing > 0.001) {
          apart.set(x - eye.x, y - eye.y, z - eye.z)
          const down = apart.dot(gaze)
          const room =
            ASIDE * showing * smooth((down + 1) / 1.5) * (1 - smooth((down - heldAt - 0.5) / 2))
          if (room > 0) {
            apart.addScaledVector(gaze, -down)
            const off = apart.length()
            if (off < room) {
              if (off < 0.001) apart.copy(sideways)
              else apart.divideScalar(off)
              x += apart.x * (room - off)
              y += apart.y * (room - off)
              z += apart.z * (room - off)
            }
          }
        }

        // How far it is from the pointer's line of sight, and which way is away from it.
        apart.set(x - eye.x, y - eye.y, z - eye.z)
        const down = apart.dot(sight)
        apart.addScaledVector(sight, -down)
        const off = apart.length() || 1

        let pushX = memory[mine + PUSH]!
        let pushY = memory[mine + PUSH + 1]!
        let pushZ = memory[mine + PUSH + 2]!
        let speedX = memory[mine + SPEED]!
        let speedY = memory[mine + SPEED + 1]!
        let speedZ = memory[mine + SPEED + 2]!

        // A spring draws it back to its place, and a shove from the pointer works against that.
        let pullX = -pushX * 3.2 - speedX * 2.6
        let pullY = -pushY * 3.2 - speedY * 2.6
        let pullZ = -pushZ * 3.2 - speedZ * 2.6

        if (current.active && down > 0.5 && off < SHY) {
          const shove = (1 - off / SHY) ** 2 * 16
          pullX += (apart.x / off) * shove
          pullY += (apart.y / off) * shove
          pullZ += (apart.z / off) * shove
        }

        if (scatter && down > 0) {
          // A click throws everything near the pointer outwards and sets it tumbling.
          const kick = 7 / (1 + off * 0.8)
          speedX += (apart.x / off) * kick
          speedY += (apart.y / off) * kick
          speedZ += (apart.z / off) * kick + sight.z * kick * 0.4
          s.scattered = clock
        }

        speedX += pullX * step
        speedY += pullY * step
        speedZ += pullZ * step
        pushX += speedX * step
        pushY += speedY * step
        pushZ += speedZ * step

        memory[mine + PUSH] = pushX
        memory[mine + PUSH + 1] = pushY
        memory[mine + PUSH + 2] = pushZ
        memory[mine + SPEED] = speedX
        memory[mine + SPEED + 1] = speedY
        memory[mine + SPEED + 2] = speedZ

        x += pushX
        y += pushY
        z += pushZ

        // Eased aside if it would otherwise pass through the camera.
        apart.set(x - eye.x, y - eye.y, z - eye.z)
        const near = apart.length()
        if (near < CLEAR) {
          if (near < 0.001) apart.set(1, 0, 0)
          apart.setLength(CLEAR)
          x = eye.x + apart.x
          y = eye.y + apart.y
          z = eye.z + apart.z
        }

        // Tumbling, weightless, a little faster when it is on the move and much faster for a while after a click.
        const hurry =
          1 + 0.5 * Math.abs(a) + (s.scattered > 0 ? 5 * Math.exp(-(clock - s.scattered) * 1.5) : 0)
        const turnX = memory[mine + TURN]! + piece.spin[0] * step * hurry
        const turnY = memory[mine + TURN + 1]! + piece.spin[1] * step * hurry
        const turnZ = memory[mine + TURN + 2]! + piece.spin[2] * step * hurry
        memory[mine + TURN] = turnX
        memory[mine + TURN + 1] = turnY
        memory[mine + TURN + 2] = turnZ

        dummy.position.set(x, y, z)
        dummy.rotation.set(piece.phase + turnX, piece.phase * 1.7 + turnY, turnZ)
        dummy.scale.setScalar(piece.scale)
        dummy.updateMatrix()
        mesh.setMatrixAt(slot, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }

    const kept = sheetMemory.current
    for (const [index, sheet] of sheets.entries()) {
      const mesh = sheetMeshes.current[index]
      if (!mesh) continue

      const [from, to] = SHOWINGS[index]!
      const through = (at - from) / (to - from)
      // Once it has been let go it is behind the camera, where it is not drawn.
      mesh.visible = entered && !outside && through < 1.2
      if (!mesh.visible) continue

      const mine = sheet.id * MEMORY
      let trailing = kept[mine + TRAILING]!
      trailing += (along - trailing) * (1 - Math.exp(-step * sheet.keeps))
      kept[mine + TRAILING] = trailing
      const behind = SLACK * Math.tanh((along - trailing) / SLACK)

      // Until its turn it wanders with the pieces, further ahead and nearer the middle.
      const a = Math.sin(clock * sheet.rates[0] + sheet.phase)
      const c = Math.sin(clock * sheet.rates[2] + sheet.phase * 2.3)
      const d = Math.sin(clock * sheet.rates[3] + sheet.phase * 0.6)
      const lane = sheet.lane + clock * sheet.drift + 0.5 * a
      const breadth = sheet.out + 0.12 * c
      let z = along + sheet.ahead + 1.3 * d + wave(sheet.ahead) - behind
      centreAt(z, middle)
      const width = widthAt(z)
      let x = middle.x + Math.cos(lane) * breadth * width
      let y = middle.y + Math.sin(lane) * breadth * width * 0.8

      const arriving = MathUtils.clamp((travelled - sheet.arrives) / ARRIVE_OVER, 0, 1)
      if (arriving < 1) {
        const settled = 1 - (1 - arriving) ** 3
        x = MathUtils.lerp(eye.x + Math.cos(lane) * 1.7, x, settled)
        y = MathUtils.lerp(eye.y + Math.sin(lane) * 1.36, y, settled)
        z = MathUtils.lerp(eye.z - 3.5, z, settled)
      }
      mesh.position.set(x, y, z)

      const turnX = kept[mine + TURN]! + sheet.spin[0] * step
      const turnY = kept[mine + TURN + 1]! + sheet.spin[1] * step
      const turnZ = kept[mine + TURN + 2]! + sheet.spin[2] * step
      kept[mine + TURN] = turnX
      kept[mine + TURN + 1] = turnY
      kept[mine + TURN + 2] = turnZ
      mesh.quaternion.setFromEuler(euler.set(sheet.phase + turnX, sheet.phase * 1.7 + turnY, turnZ))

      if (through > 0) {
        const nearing = smooth(through / CLOSE_OVER)
        const going = smooth((through - LET_GO_FROM) / (1 - LET_GO_FROM)) ** 2

        // Its turn: it comes back to the middle of the view, a little above
        // centre, and hangs there, never quite still.
        held
          .copy(eye)
          .addScaledVector(gaze, heldAt)
          .addScaledVector(
            upright,
            heldAt * closeHalf * 0.08 + Math.sin(clock * 0.7 + sheet.phase) * 0.05,
          )
          .addScaledVector(sideways, Math.sin(clock * 0.5 + sheet.phase) * 0.06)
        mesh.position.lerp(held, nearing)

        // Then it is let go: off to one side, past the camera and away behind it.
        if (going > 0) {
          letGo
            .copy(eye)
            .addScaledVector(sideways, sheet.side * 2.3)
            .addScaledVector(gaze, -3 - Math.max(0, through - 1) * 30)
          mesh.position.lerp(letGo, going)
        }

        // It turns to face the camera, leaning with the pointer, and turns
        // away again as it goes.
        euler.set(
          Math.sin(clock * 0.6 + sheet.phase) * 0.04 - s.steerY * 0.12,
          -sheet.side * (0.12 + going) +
            Math.sin(clock * 0.45 + sheet.phase) * 0.07 +
            s.steerX * 0.18,
          -0.03 * sheet.side,
        )
        turned.setFromEuler(euler).premultiply(facing)
        mesh.quaternion.slerp(turned, smooth(through / (CLOSE_OVER * 0.8)))
      }
    }

    // The music is told where things have got to.
    const arrived = smooth((s.enter - 0.2) / 0.7)
    flightSound.near = arrived * (outside ? 1 - smooth((out - 0.3) / 0.6) : 1)
    flightSound.depth = entered ? depth * 0.7 + 0.3 : tipped * 0.3
    flightSound.rush = s.rush
    flightSound.calm = calm
  })

  return (
    <>
      <ambientLight intensity={0.3} />
      <directionalLight position={[-5, 6, 9]} intensity={2.2} />
      {/* The same from the other side, for the far mark, which faces the other way. */}
      <directionalLight ref={farKey} position={[-4, 5, -8]} intensity={0} />
      {moods[0].colours.map((colour, index) => (
        <directionalLight
          key={index}
          ref={(light) => {
            rims.current[index] = light
          }}
          position={index === 0 ? [-9, 3, -4] : [9, -3, -4]}
          color={colour}
          intensity={1.6}
        />
      ))}

      <group ref={mark}>
        <mesh ref={body} geometry={markGeometry} material={markMaterials} />

        {/* The tunnel's own space: its mouth on the top of the stem, running down into it. */}
        <group ref={frame} position={mouth.centre} rotation={[Math.PI / 2, 0, 0]}>
          <mesh
            ref={opening}
            geometry={mouthGeometry}
            material={mouthMaterial}
            position={[0, 0, -0.003]}
          />
          <sprite ref={glow} material={glowMaterial} position={[0, 0, -0.05]} scale={2.2} />
          <pointLight ref={spill} position={[0, 0, -0.6]} intensity={0} distance={5} decay={1.6} />

          {sets.map((set, index) => (
            <instancedMesh
              key={`${set.shape}-${set.items.length}`}
              ref={(mesh) => {
                meshes.current[index] = mesh
              }}
              args={[set.geometry, pieceMaterial, set.items.length]}
              frustumCulled={false}
              visible={false}
            />
          ))}

          {sheets.map((sheet, index) => (
            <mesh
              key={sheet.id}
              ref={(mesh) => {
                sheetMeshes.current[index] = mesh
              }}
              geometry={sheetGeometry}
              material={sheet.material}
              frustumCulled={false}
              visible={false}
            />
          ))}

          {/*
           * The far end. A second mark stands across it, turned to face
           * down the tunnel, with the tunnel's last plane filling the
           * opening in its bowl. It is only there once the camera is out.
           */}
          <group ref={far} position={farMark} rotation={[0, 0, Math.PI]} visible={false}>
            <mesh geometry={markGeometry} material={markMaterials} />
          </group>
          <mesh
            ref={wayOut}
            geometry={wayOutGeometry}
            material={wayOutMaterial}
            position={[0, 0, END]}
            visible={false}
          />
          <pointLight
            ref={farSpill}
            position={[0, 0, END + 0.3]}
            color={hallLight}
            intensity={0}
            distance={4}
            decay={1.6}
          />
        </group>
      </group>

      <mesh
        ref={view}
        geometry={viewGeometry}
        material={insideMaterial}
        renderOrder={-1}
        frustumCulled={false}
        visible={false}
      />
    </>
  )
}

function Ready({ onReady }: { onReady: () => void }) {
  const frames = useRef(0)

  useFrame(() => {
    frames.current += 1
    if (frames.current === 2) onReady()
  })

  return null
}
