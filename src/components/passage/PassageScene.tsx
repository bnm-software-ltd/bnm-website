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
import { music } from './score'
import {
  centreAt,
  END,
  endLight,
  hallAt,
  hole,
  insideMaterial,
  latticeAt,
  lightAt,
  mouth,
  mouthGeometry,
  mouthMaterial,
  pieceMaterial,
  RADIUS,
  sereneAt,
  sheetMaterial,
  TO_HALL,
  TO_LATTICE,
  TO_SERENE,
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
const FOV_SERENE = 60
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
 * in the scroll. The last two stretches are taken slowest.
 */
const flight: [number, number][] = [
  [2.39, 0],
  [5.3, TO_LATTICE],
  [8.2, TO_HALL],
  [10.8, TO_SERENE],
  [15.6, END],
]
/** And the way out: backing away from the far mark, quickly at first and then settling. */
const OUT_FROM = 15.6
const OUT_TO = 16.9

/**
 * When each project is shown, from where in the scroll to where: one in
 * each stretch. Over each the camera closes on a sheet, holds it in the
 * middle of the view, and lets it go by.
 */
const SHOWINGS: [number, number][] = [
  [3.45, 5],
  [6, 7.55],
  [8.75, 10.2],
  [11.3, 12.75],
]
/** The share of a showing spent closing in, and where in it the letting go starts. */
const CLOSE_OVER = 0.3
const LET_GO_FROM = 0.72

/** Well into the last stretch the camera goes on through everything still flying, and leaves it behind. */
const LEAVE_FROM = 13.5
const LEAVE_TO = 14.3
/** It has the corridor to itself for a while, and only just before the far end does it turn round to back out. */
const ROUND_FROM = 15.05
const ROUND_TO = 15.52

/** How fast the wall streams past with the page still, in scene units a second, by stretch. */
const CRUISE_MARBLE = 9
const CRUISE_LATTICE = 17
const CRUISE_HALL = 2.6
const CRUISE_SERENE = 1.5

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
// All of it is solid. A piece that meets a sheet is stopped by it and
// knocked away, tumbling, and the sheet is shoved and tipped a little by
// the knock. Two pieces that meet push each other apart.
//
// Nothing is ever made to appear or vanish. Everything flies in past the
// camera from behind it as it enters. A sheet that has been shown goes by
// to one side. Near the end the camera goes on through the pieces that
// are left, and by the time it turns round to leave they are a long way
// back down the tunnel and out of sight.

/** The pieces' size against their size in the hero. */
const PIECE_SIZE = 0.46
const PIECES = 48
const PIECES_NARROW = 24
/** How far the camera travels while a piece flies in to its place. */
const ARRIVE_OVER = 14
/** How near the camera a piece may come before it is eased aside. */
const CLEAR = 1.9
/** How near the pointer's line of sight a piece has to be to shy from it. */
const SHY = 1.5
/** The most a piece falls behind its place when the page is moving quickly. */
const SLACK = 1.8
/** How wide a way is kept clear between the camera and a sheet it is showing. */
const ASIDE = 1.9

/** What the scene remembers about each piece from one frame to the next. */
const MEMORY = 11
const PUSH = 0
const SPEED = 3
const TURN = 6
const TRAILING = 9
const KNOCKED = 10

/** Half a sheet's size each way, for telling what has run into it. */
const SHEET_HALF = [SHEET.width / 2, SHEET.height / 2, SHEET.depth / 2] as const
/** No piece further from a sheet's middle than this can be touching it. */
const SHEET_NEAR = Math.hypot(SHEET.width, SHEET.height) / 2 + 1.2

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
  /** Half its size along each of its own three directions, for what it runs into. */
  half: [number, number, number]
  /** How much room it takes among the other pieces, as if it were round. */
  girth: number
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
const extent = new Vector3()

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
      half: [0, 0, 0],
      girth: 0,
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

    const { geometry } = pieces[ownShape]
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const size = geometry.boundingBox!.getSize(extent)
    floater.half = [
      (size.x / 2) * floater.scale,
      (size.y / 2) * floater.scale,
      (size.z / 2) * floater.scale,
    ]
    floater.girth = ((floater.half[0] + floater.half[1] + floater.half[2]) / 3) * 1.1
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
/** For working out what has run into a sheet: places and directions in the sheet's own measure and the piece's. */
const within = new Vector3()
const normal = new Vector3()
const along3 = new Vector3()
const sheetTurn = new Quaternion()
const pieceTurn = new Quaternion()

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
  /** Where each piece and each sheet was a frame ago, which is how fast each is going. */
  const piecePlaces = useRef(new Float32Array(PIECES * 3))
  const sheetPlaces = useRef(new Float32Array(SHOWINGS.length * 3))
  const sheetSpeeds = useRef(new Float32Array(SHOWINGS.length * 3))
  /** How far each sheet has been tipped by a knock, two ways, and how fast it is still tipping. */
  const sheetTips = useRef(new Float32Array(SHOWINGS.length * 4))
  /** The knocks each sheet has taken this frame: a shove, and a twist each of the two ways. */
  const sheetBlows = useRef(new Float32Array(SHOWINGS.length * 5))
  const girths = useMemo(() => {
    const all = new Float32Array(PIECES)
    for (const set of sets) for (const piece of set.items) all[piece.id] = piece.girth
    return all
  }, [sets])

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
    flew: false,
    /** Whether a sheet is on its way to the camera or being held there, as the sound has it, and when each of its two sounds last played. */
    coming: false,
    held: false,
    arrived: -1,
    departed: -1,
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
    const still = sereneAt(along)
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

    // A sheet is heard coming in, early in its approach, and heard going,
    // once it has been held and starts to leave. Scrolling back up it
    // comes in from where it went, which sounds as coming in too.
    // Neither sound plays twice in quick succession.
    if (showing < 0.12) {
      s.coming = false
    } else if (showing > 0.25 && !s.coming) {
      s.coming = true
      if (clock - s.arrived > 0.5) {
        s.arrived = clock
        music.sheet('arrive', sheets[shown]?.side ?? 1)
      }
    }
    if (showing > 0.9) {
      s.held = true
    } else if (s.held && showing < 0.75) {
      s.held = false
      // Jumped away from altogether, it goes without a sound.
      if (showing > 0.05 && clock - s.departed > 0.5) {
        s.departed = clock
        music.sheet('depart', sheets[shown]?.side ?? 1)
      }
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

      const wide =
        FOV_MARBLE +
        (FOV_LATTICE - FOV_MARBLE) * lined +
        (FOV_HALL - FOV_MARBLE) * calm +
        (FOV_SERENE - FOV_HALL) * still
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
      CRUISE_HALL * calm * (1 - still) +
      CRUISE_SERENE * still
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

    // On the way out the far mark is lit from the camera's side, and the corridor's light spills from its opening.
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
    // How fast a thing is going is where it is now against where it was a
    // frame ago. On the first frame after a gap that tells nothing, so
    // nothing is taken to have struck anything.
    const moving = flying && s.flew
    s.flew = flying

    // The sheets first, because the pieces have to know where they are.
    const kept = sheetMemory.current
    const sheetWere = sheetPlaces.current
    const sheetGoing = sheetSpeeds.current
    const tips = sheetTips.current
    const blows = sheetBlows.current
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
      let z = along + sheet.ahead + 0.7 * d + wave(sheet.ahead) - behind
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

      // Whatever knocked into it last frame shoves it and tips it. It
      // comes back from both, as if on a spring.
      const blow = index * 5
      const tip = index * 4
      for (let axis = 0; axis < 3; axis += 1) {
        let shove = kept[mine + PUSH + axis]!
        let speed = kept[mine + SPEED + axis]! + blows[blow + axis]!
        speed += (-shove * 7 - speed * 3.6) * step
        shove += speed * step
        kept[mine + PUSH + axis] = shove
        kept[mine + SPEED + axis] = speed
      }
      mesh.position.x += kept[mine + PUSH]!
      mesh.position.y += kept[mine + PUSH + 1]!
      mesh.position.z += kept[mine + PUSH + 2]!
      for (let axis = 0; axis < 2; axis += 1) {
        let tipped = tips[tip + axis]!
        let speed = tips[tip + 2 + axis]! + blows[blow + 3 + axis]!
        speed += (-tipped * 9 - speed * 3.2) * step
        tipped += speed * step
        tips[tip + axis] = MathUtils.clamp(tipped, -0.6, 0.6)
        tips[tip + 2 + axis] = speed
      }
      mesh.quaternion.multiply(turned.setFromEuler(euler.set(tips[tip]!, tips[tip + 1]!, 0)))
      blows.fill(0, blow, blow + 5)

      const was = index * 3
      sheetGoing[was] = moving ? (mesh.position.x - sheetWere[was]!) / step : 0
      sheetGoing[was + 1] = moving ? (mesh.position.y - sheetWere[was + 1]!) / step : 0
      sheetGoing[was + 2] = moving ? (mesh.position.z - sheetWere[was + 2]!) / step : 0
      sheetWere[was] = mesh.position.x
      sheetWere[was + 1] = mesh.position.y
      sheetWere[was + 2] = mesh.position.z
    }

    const memory = pieceMemory.current
    const were = piecePlaces.current
    for (const [index, set] of sets.entries()) {
      const mesh = meshes.current[index]
      if (!mesh) continue
      mesh.visible = flying
      if (!flying) continue

      for (const [slot, piece] of set.items.entries()) {
        const mine = piece.id * MEMORY
        const place3 = piece.id * 3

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
        let knocked = memory[mine + KNOCKED]! * Math.exp(-step * 1.6)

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

        // Where it was a frame ago, and from that how fast it is going.
        const wasX = were[place3]!
        const wasY = were[place3 + 1]!
        const wasZ = were[place3 + 2]!

        // Any other piece it has run into pushes it off, the harder the further in it is.
        if (moving) {
          for (let other = 0; other < were.length; other += 3) {
            if (other === place3) continue
            const overX = wasX - were[other]!
            const overY = wasY - were[other + 1]!
            const overZ = wasZ - were[other + 2]!
            const room = piece.girth + girths[other / 3]!
            const near = overX * overX + overY * overY + overZ * overZ
            if (near >= room * room || near < 0.000001) continue
            const gap = Math.sqrt(near)
            const press = ((room - gap) * 30) / gap
            pullX += overX * press
            pullY += overY * press
            pullZ += overZ * press
          }
        }

        speedX += pullX * step
        speedY += pullY * step
        speedZ += pullZ * step
        pushX += speedX * step
        pushY += speedY * step
        pushZ += speedZ * step

        x += pushX
        y += pushY
        z += pushZ

        // Tumbling, weightless: a little faster when it is on the move, and
        // much faster for a while after a click or a knock. This is settled
        // before it meets anything, because how far a piece reaches depends
        // on which way it is turned.
        const hurry =
          1 +
          0.5 * Math.abs(a) +
          4 * knocked +
          (s.scattered > 0 ? 5 * Math.exp(-(clock - s.scattered) * 1.5) : 0)
        const turnX = memory[mine + TURN]! + piece.spin[0] * step * hurry
        const turnY = memory[mine + TURN + 1]! + piece.spin[1] * step * hurry
        const turnZ = memory[mine + TURN + 2]! + piece.spin[2] * step * hurry
        memory[mine + TURN] = turnX
        memory[mine + TURN + 1] = turnY
        memory[mine + TURN + 2] = turnZ
        dummy.rotation.set(piece.phase + turnX, piece.phase * 1.7 + turnY, turnZ)

        // The sheets are solid. A piece that has got into one is put back
        // outside it, the speed it came in with is turned round, and both
        // of them feel the knock.
        if (moving) {
          pieceTurn.copy(dummy.quaternion).invert()
          const goingX = (x - wasX) / step
          const goingY = (y - wasY) / step
          const goingZ = (z - wasZ) / step

          for (let card = 0; card < sheets.length; card += 1) {
            const sheet = sheetMeshes.current[card]
            if (!sheet?.visible) continue

            // The piece's middle, in the sheet's own measure.
            within.set(x - sheet.position.x, y - sheet.position.y, z - sheet.position.z)
            if (within.lengthSq() > SHEET_NEAR * SHEET_NEAR) continue
            within.applyQuaternion(sheetTurn.copy(sheet.quaternion).invert())

            // The nearest point of the sheet to it, and the line from there to the piece.
            const touchX = MathUtils.clamp(within.x, -SHEET_HALF[0], SHEET_HALF[0])
            const touchY = MathUtils.clamp(within.y, -SHEET_HALF[1], SHEET_HALF[1])
            const touchZ = MathUtils.clamp(within.z, -SHEET_HALF[2], SHEET_HALF[2])
            normal.set(within.x - touchX, within.y - touchY, within.z - touchZ)
            let clearBy = normal.length()
            if (clearBy < 0.00001) {
              // Its middle is inside the sheet. It goes out through the nearer face.
              normal.set(0, 0, within.z < 0 ? -1 : 1)
              clearBy = Math.abs(within.z) - SHEET_HALF[2]
            } else {
              normal.divideScalar(clearBy)
            }
            /** How squarely the knock lands on the sheet's face, which is what tips it. */
            const faceOn = normal.z
            normal.applyQuaternion(sheet.quaternion)

            // How far the piece itself reaches along that line, turned as it is.
            along3.copy(normal).applyQuaternion(pieceTurn)
            const reach =
              Math.abs(along3.x) * piece.half[0] +
              Math.abs(along3.y) * piece.half[1] +
              Math.abs(along3.z) * piece.half[2]
            const overlap = reach - clearBy
            if (overlap <= 0) continue

            x += normal.x * overlap
            y += normal.y * overlap
            z += normal.z * overlap
            pushX += normal.x * overlap
            pushY += normal.y * overlap
            pushZ += normal.z * overlap

            // How fast the two are closing along that line. Under 0 is towards each other.
            const closing =
              (goingX - sheetGoing[card * 3]!) * normal.x +
              (goingY - sheetGoing[card * 3 + 1]!) * normal.y +
              (goingZ - sheetGoing[card * 3 + 2]!) * normal.z
            const inward = speedX * normal.x + speedY * normal.y + speedZ * normal.z
            if (inward < 0) {
              speedX -= normal.x * inward
              speedY -= normal.y * inward
              speedZ -= normal.z * inward
            }
            if (closing < -0.3) {
              const struck = Math.min(-closing, 5)
              speedX += normal.x * struck * 0.9
              speedY += normal.y * struck * 0.9
              speedZ += normal.z * struck * 0.9
              knocked = Math.min(1.5, knocked + 0.3 + 0.25 * struck)

              // The sheet is a good deal heavier than a piece.
              const jolt = struck * 0.14 * (piece.scale / PIECE_SIZE)
              const blow = card * 5
              blows[blow] = blows[blow]! - normal.x * jolt
              blows[blow + 1] = blows[blow + 1]! - normal.y * jolt
              blows[blow + 2] = blows[blow + 2]! - normal.z * jolt
              blows[blow + 3] = blows[blow + 3]! - touchY * faceOn * jolt * 1.5
              blows[blow + 4] = blows[blow + 4]! + touchX * faceOn * jolt * 1.5
            }
          }
        }

        memory[mine + PUSH] = pushX
        memory[mine + PUSH + 1] = pushY
        memory[mine + PUSH + 2] = pushZ
        memory[mine + SPEED] = speedX
        memory[mine + SPEED + 1] = speedY
        memory[mine + SPEED + 2] = speedZ
        memory[mine + KNOCKED] = knocked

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

        were[place3] = x
        were[place3 + 1] = y
        were[place3 + 2] = z

        dummy.position.set(x, y, z)
        dummy.scale.setScalar(piece.scale)
        dummy.updateMatrix()
        mesh.setMatrixAt(slot, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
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
            color={endLight}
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
