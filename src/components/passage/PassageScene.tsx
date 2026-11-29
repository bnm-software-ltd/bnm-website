'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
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
  type PieceFinish,
  type PieceShape,
} from '@/components/hero/geometry'
import { makeGlow } from '@/components/hero/glow'
import { moods, settings, useSettings, type Settings } from '@/components/hero/settings'
import { markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

import { flightSound, SCREENS, type Journey } from './journey'
import {
  centreAt,
  END,
  HALL_LIGHT,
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
  paused: boolean
  onReady: () => void
}

const FOV = 32
/** How wide the view opens in each stretch. Wide feels fast, and the hall is the narrowest. */
const FOV_MARBLE = 68
const FOV_LATTICE = 76
const FOV_HALL = 54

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
 * in the scroll. The lattice is crossed quickest.
 */
const flight: [number, number][] = [
  [2.39, 0],
  [4.6, TO_LATTICE],
  [6.6, TO_HALL],
  [9.2, END],
]
/** And the way out: backing away from the far mark, quickly at first and then settling. */
const OUT_FROM = 9.2
const OUT_TO = 10.5

/** In the hall the camera lets the pieces it has been following go by, and turns to keep them in view. */
const TURN_FROM = END - 46
const TURN_OVER = 30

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
// The pieces. They are the hero's own, in whatever shape and finish it is
// set to, a good deal smaller. They travel with the camera the whole way,
// each in its own place ahead of it: a handful together in the middle, as
// the thing being followed, and the rest spread round and beyond them.
//
// None of them is ever made to appear or vanish. They fly in past the
// camera from behind it as it enters, they fly back past it when it turns
// round in the hall, and once it is out they come out through the opening
// after it and on past it off the screen.

/** The pieces' size against their size in the hero. */
const PIECE_SIZE = 0.4
const LEADERS = 6
const OTHERS = 46
const OTHERS_NARROW = 22
/** How far ahead of the camera the leading group keeps, and how far behind it they end up once it has turned. */
const LEAD = 7.5
const TRAIL = 7.75
/** Where the leaders come in the order the pieces take turns in: about a quarter of the way through. */
const LEAD_ORDER = 0.25
/** How far the camera travels while a piece flies in to its place. */
const ARRIVE_OVER = 14
/** How near the camera a piece may come before it is eased aside. */
const CLEAR = 1.15
/** How near the pointer's line of sight a piece has to be to shy from it. */
const SHY = 1.5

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

type Floater = {
  /** Its place in the scene's own record of where each piece has been pushed to. */
  id: number
  leader: boolean
  scale: number
  /** Where round the middle line it sits and how far out. A leader's are round the group's own middle. */
  angle: number
  out: number
  /** How far ahead of the camera its place is. */
  ahead: number
  /** How far down the tunnel the camera is when it sets off to fly in. */
  arrives: number
  /** Its turn, 0 first and 1 last, to go by in the hall and to leave at the end. The nearest go first. */
  order: number
  /** Which way round the camera it goes once it is out, and how wide of it. */
  leaves: number
  wide: number
  phase: number
  spin: [number, number, number]
}

type FloaterSet = {
  shape: PieceShape
  geometry: BufferGeometry
  items: Floater[]
}

function dealFloaters(shape: Settings['shape'], finish: Settings['finish'], narrow: boolean) {
  const random = seeded(53)
  const turn = Math.PI * 2
  const others = narrow ? OTHERS_NARROW : OTHERS
  const count = LEADERS + others

  const floaters = Array.from({ length: count }, (_, id): Floater => {
    const spec = pieceSpecs[id % pieceSpecs.length]!
    const leader = id < LEADERS
    return {
      id,
      leader,
      scale: spec.scale * PIECE_SIZE * (leader ? 1.2 : 1),
      angle: leader ? ((id + random() * 0.4) / LEADERS) * turn : random() * turn,
      // Leaders ring the group's middle. The others keep mostly to the outside of the tunnel.
      out: leader ? 0.7 + random() * 0.5 : 0.3 + 0.52 * Math.sqrt(random()),
      ahead: leader ? LEAD + (random() - 0.5) * 2.6 : 3 + 14 * random() ** 0.9,
      // The leaders are in first, one after another, and the others follow them.
      arrives: leader ? 0.5 + id * 0.9 : 3 + ((id - LEADERS) / others) * 17,
      order: LEAD_ORDER,
      leaves: random() * turn,
      wide: 2.2 + random() * 1.6,
      phase: random() * turn,
      spin: [(random() - 0.5) * 0.7, (random() - 0.5) * 0.7, (random() - 0.5) * 0.4],
    }
  })

  // The others take their turns in order of how near the camera they keep.
  const ranked = floaters.filter((floater) => !floater.leader).sort((a, b) => a.ahead - b.ahead)
  for (const [rank, floater] of ranked.entries()) floater.order = rank / Math.max(1, others - 1)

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

/** How far a piece has got in going by the camera in the hall, 0 to 1. The nearest start first. */
const passed = (turning: number, order: number) => smooth(turning * 1.35 - order * 0.35)

export default function PassageScene({ journey, paused, onReady }: Props) {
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
      <Flight journey={journey} />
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
const group = new Vector3()
const eye = new Vector3()
const sight = new Vector3()
const apart = new Vector3()
const middle = new Vector2()
const dummy = new Object3D()
const glowColour = new Color()
const toTunnel = new Matrix4()

/** How wide the mark is, which is what has to fit across a narrow screen. */
const MARK_WIDTH = (markSize.width / markSize.height) * MARK_HEIGHT

function Flight({ journey }: { journey: RefObject<Journey> }) {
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

  const tune = useSettings()
  // A narrow screen is mostly a phone, and gets half as many.
  const narrow = useThree((three) => three.size.width / three.size.height < 0.8)
  const sets = useMemo(
    () => dealFloaters(tune.shape, tune.finish, narrow),
    [tune.shape, tune.finish, narrow],
  )
  useEffect(() => () => sets.forEach((set) => set.geometry.dispose()), [sets])

  /** For each piece: how far it has been pushed off its place, how fast it is still going, and how it has turned. */
  const pushed = useRef(new Float32Array((LEADERS + OTHERS) * 9))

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
  })

  useFrame(({ camera, size }, delta) => {
    const s = state.current
    const logo = mark.current
    const tube = frame.current
    if (!logo || !tube) return

    const step = Math.min(delta, 1 / 20)
    s.clock += step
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

    const turned = smooth(p / TURN_TO)
    const tipped = smooth((p - TIP_FROM) / (TIP_TO - TIP_FROM))
    const closing = MathUtils.clamp((p - TIP_FROM) / (CROSS - TIP_FROM), 0, 1)
    /** How far the camera is from the top of the mark. It closes slowly, then all at once. */
    const gap = distance * (1.12 - 0.12 * turned) * (1 - closing ** 3)
    const entered = p >= CROSS || gap < 0.04

    // The mark. It starts as it hangs in the hero and goes once round, ending face on.
    const yaw = MathUtils.lerp(MARK_TILT.y - (1 - s.enter) * 0.7, Math.PI * 2, turned)
    const pitch = MathUtils.lerp(MARK_TILT.x, Math.PI / 2, tipped)
    logo.rotation.set(pitch, yaw, 0)

    // As it tips, it is moved so the middle of its top comes to the middle of the view.
    offset.copy(mouthCentre).applyEuler(logo.rotation)
    logo.position.copy(offset).multiplyScalar(-tipped)
    logo.position.y += Math.sin(s.clock * 0.7) * 0.035 * (1 - tipped) - (1 - s.enter) * 0.8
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
    const turning = smooth((along - TURN_FROM) / TURN_OVER)

    // The group being followed: ahead of the camera for most of the way.
    // In the hall it swings out to one side and is let go by, to end up
    // as far behind as it was ahead.
    const leadPassed = passed(turning, LEAD_ORDER)
    const groupAt = along + MathUtils.lerp(LEAD, -TRAIL, leadPassed)
    centreAt(groupAt, middle)
    group.set(middle.x + Math.sin(Math.PI * leadPassed) * 2, middle.y, groupAt)

    let fov = FOV

    if (outside) {
      // Backing straight out of the opening, then drifting across to face the whole mark.
      const across = smooth(out * 1.6)
      tube.localToWorld(place.set(farMark.x * across, farMark.y * across, travelled))
      target.set(farMark.x, farMark.y, farMark.z).lerp(group, 1 - across)
      tube.localToWorld(target)

      lens.position.copy(place)
      lens.up.set(0, 1, 0)
      lens.lookAt(target)
      fov = MathUtils.lerp(FOV_HALL, FOV, smooth(out * 2.5))
    } else if (entered) {
      // Down the middle of the tube, wherever that has wandered to. The pointer steers a little way off it.
      const reach = RADIUS * 0.34 * smooth(along / 8) * (1 - turning)
      centreAt(along, middle)
      tube.localToWorld(place.set(middle.x, middle.y, along))
      place.x += s.steerX * reach
      place.y += s.steerY * reach

      // Looking at where the tube goes next, until the turn, when it looks at the group instead.
      centreAt(along + 7, middle)
      target.set(middle.x, middle.y, along + 7).lerp(group, smooth(turning * 3))
      tube.localToWorld(target)
      target.x += s.steerX * reach * 0.4
      target.y += s.steerY * reach * 0.4

      lens.position.copy(place)
      lens.up.set(0, 1, 0)
      lens.lookAt(target)
      // A slow roll, and a lean into the pointer. Neither in the hall, which is level.
      const loose = depth * (1 - calm)
      lens.rotateZ(Math.sin(s.clock * 0.23) * 0.1 * loose - s.steerX * 0.12 * loose)

      const wide = FOV_MARBLE + (FOV_LATTICE - FOV_MARBLE) * lined + (FOV_HALL - FOV_MARBLE) * calm
      fov = MathUtils.lerp(FOV, wide, smooth((along - 0.5) / 13)) + s.surge * 9 * (1 - calm)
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

    // The wall keeps streaming past with the page still, at each stretch's own pace.
    const cruise =
      CRUISE_MARBLE * (0.3 + 0.7 * depth) * (1 - lined - calm) +
      CRUISE_LATTICE * lined +
      CRUISE_HALL * calm
    s.flow += step * (cruise + s.surge * 46 * (1 - calm))
    uniforms.uTime.value = s.clock
    uniforms.uFlow.value = s.flow
    uniforms.uDepth.value = depth
    uniforms.uSurge.value = s.surge * (1 - 0.6 * calm)
    uniforms.uOutside.value = outside ? 1 : 0
    // Once the camera is well back and the pieces have all come out, the light
    // in the opening goes out and the mark is only the mark.
    const fade = outside ? 1 - smooth((out - 0.74) / 0.22) : 1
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
    lightAt(s.clock * 0.03 + 0.3, glowColour)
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
    if (farSpill.current) {
      lightAt(HALL_LIGHT, farSpill.current.color)
      farSpill.current.intensity = outside ? 5 * fade : 0
    }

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

    // The pointer's line of sight, in the tunnel's space, for the pieces to shy from.
    eye.copy(lens.position).applyMatrix4(toTunnel)
    sight
      .set(current.x, current.y, 0.5)
      .unproject(lens)
      .sub(lens.position)
      .normalize()
      .transformDirection(toTunnel)
    const scatter = pressed && entered

    const state9 = pushed.current
    for (const [index, set] of sets.entries()) {
      const mesh = meshes.current[index]
      if (!mesh) continue
      mesh.visible = entered
      if (!entered) continue

      for (const [slot, piece] of set.items.entries()) {
        const at = piece.id * 9

        // Its place: so far ahead of the camera, or behind it once it has gone by in the hall.
        const gone = passed(turning, piece.order)
        const round = piece.leader ? piece.angle + s.clock * 0.13 : piece.angle
        let z = along + MathUtils.lerp(piece.ahead, -(2.5 + piece.ahead * 0.75), gone)
        centreAt(z, middle)
        let x: number
        let y: number

        if (piece.leader) {
          const breadth = piece.out * (1 + 0.12 * Math.sin(s.clock * 0.4 + piece.phase))
          x = middle.x + Math.sin(Math.PI * gone) * 2 + Math.cos(round) * breadth
          y = middle.y + Math.sin(round) * breadth * 0.8
        } else {
          const width = widthAt(z)
          x =
            middle.x +
            Math.cos(round) * piece.out * width +
            Math.sin(s.clock * 0.21 + piece.phase) * 0.3
          y =
            middle.y +
            Math.sin(round) * piece.out * width * 0.8 +
            Math.cos(s.clock * 0.17 + piece.phase * 1.7) * 0.25
        }

        // On the way in it starts behind the camera and out to one side,
        // and flies forward past it to that place, quickly and then settling.
        const arriving = MathUtils.clamp((travelled - piece.arrives) / ARRIVE_OVER, 0, 1)
        if (arriving < 1) {
          const settled = 1 - (1 - arriving) ** 3
          x = MathUtils.lerp(eye.x + Math.cos(round) * 1.7, x, settled)
          y = MathUtils.lerp(eye.y + Math.sin(round) * 1.36, y, settled)
          z = MathUtils.lerp(eye.z - 3.5, z, settled)
        }

        // On the way out it gathers speed towards the opening, comes
        // through the middle of it, and flies on past the camera and off
        // the screen, to end up behind it.
        const leaving = outside ? MathUtils.clamp((out - 0.1 - 0.32 * piece.order) / 0.3, 0, 1) : 0
        if (leaving > 0) {
          const throughX = Math.cos(piece.leaves) * 0.07
          const throughY = Math.sin(piece.leaves) * 0.05
          const throughZ = END + 0.5
          if (leaving < 0.42) {
            const towards = (leaving / 0.42) ** 2
            x = MathUtils.lerp(x, throughX, towards)
            y = MathUtils.lerp(y, throughY, towards)
            z = MathUtils.lerp(z, throughZ, towards)
          } else {
            const beyond = (leaving - 0.42) / 0.58
            x = MathUtils.lerp(throughX, eye.x + Math.cos(piece.leaves) * piece.wide, beyond)
            y = MathUtils.lerp(throughY, eye.y + Math.sin(piece.leaves) * piece.wide * 0.75, beyond)
            z = MathUtils.lerp(throughZ, eye.z + 4, beyond)
          }
        }

        // How far it is from the pointer's line of sight, and which way is away from it.
        apart.set(x - eye.x, y - eye.y, z - eye.z)
        const down = apart.dot(sight)
        apart.addScaledVector(sight, -down)
        const off = apart.length() || 1

        let pushX = state9[at]!
        let pushY = state9[at + 1]!
        let pushZ = state9[at + 2]!
        let speedX = state9[at + 3]!
        let speedY = state9[at + 4]!
        let speedZ = state9[at + 5]!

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
          s.scattered = s.clock
        }

        speedX += pullX * step
        speedY += pullY * step
        speedZ += pullZ * step
        pushX += speedX * step
        pushY += speedY * step
        pushZ += speedZ * step

        state9[at] = pushX
        state9[at + 1] = pushY
        state9[at + 2] = pushZ
        state9[at + 3] = speedX
        state9[at + 4] = speedY
        state9[at + 5] = speedZ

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

        // Tumbling slowly, weightless, and faster for a while after a click.
        const hurry = s.scattered > 0 ? 1 + 5 * Math.exp(-(s.clock - s.scattered) * 1.5) : 1
        const turnX = state9[at + 6]! + piece.spin[0] * step * hurry
        const turnY = state9[at + 7]! + piece.spin[1] * step * hurry
        const turnZ = state9[at + 8]! + piece.spin[2] * step * hurry
        state9[at + 6] = turnX
        state9[at + 7] = turnY
        state9[at + 8] = turnZ

        dummy.position.set(x, y, z)
        dummy.rotation.set(piece.phase + turnX, piece.phase * 1.7 + turnY, turnZ)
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
