'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  BallCollider,
  ConvexHullCollider,
  CylinderCollider,
  Physics,
  RigidBody,
  type CollisionEnterPayload,
  type RapierRigidBody,
} from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  RGBAFormat,
  Scene as ThreeScene,
  SphereGeometry,
  SpriteMaterial,
  Vector3,
  type DirectionalLight,
  type Fog,
  type Group,
  type PerspectiveCamera,
  type PointLight,
  type SpotLight,
  type Sprite,
} from 'three'

import { palette } from '@/lib/palette'

import {
  MARK_DEPTH,
  MARK_TILT,
  markGeometry,
  markHulls,
  pieces,
  pieceSpecs,
  PIECES_LIMIT,
  PIECES_MAX,
  seeded,
  type PieceBounds,
  type PieceFinish,
} from './geometry'
import { defaults, moods, settings, useSettings } from './settings'
import { notes, sound } from './sound'

export type Pointer = {
  /** Position across the hero, -1 to 1, y upwards. */
  x: number
  y: number
  /** False until the pointer has moved, and after it leaves. */
  active: boolean
  /** Counts clicks and taps. The scene reacts each time it goes up. */
  presses: number
}

type Props = {
  pointer: RefObject<Pointer>
  /** 0 with the hero in view, rising to 1 as it scrolls away. */
  release: RefObject<number>
  paused: boolean
  onReady: () => void
}

const FOV = 32
/** How much of the scene must fit in frame, in scene units. */
const FRAME_HEIGHT = 8.6
const FRAME_WIDTH = 7.4

const PUSH = 8
/** How far past the edge of the screen a released piece may drift, as a multiple of the frame. */
const LEASH = 1.9
const SWIRL = 0.5
/** How firmly the pieces are held to the mark's depth. Low enough that they pile two deep. */
const FLATTEN = 5

/** The pointer pushes two ways: a solid ball under it, and a field round it that shoves from a distance. */
const POINTER_RADIUS = 1.1
const POINTER_REACH = 3.8
/** Extra shove for each unit per second the pointer is moving, so a fast sweep throws things. */
const POINTER_SWEEP = 3.4
const POINTER_SWEEP_LIMIT = 26

const BURST_REACH = 8.5

/** How hard a click knocks the mark round, and the spring that brings it back. */
const KNOCK = 1.5
const KNOCK_SPRING = 38
const KNOCK_DRAG = 5

/** A strike slower than this, in scene units a second, makes no sound. */
const CLINK_FROM = 1
/** One this fast or faster is as loud as a clink gets. */
const CLINK_FULL = 10

/** The most pieces a narrow screen is given, however many are asked for. */
const PIECES_NARROW = 40

const ORB_REACH = 8
/** How hard an orb is drawn towards the spot it is wandering to. */
const ORB_SPRING = 5
/** Kept clear of surfaces by this much, so its glow is never cut off by one. */
const ORB_MARGIN = 0.14

/** The width and height of what the camera sees at the mark's depth. */
function frame(aspect: number) {
  const height = Math.max(FRAME_HEIGHT, FRAME_WIDTH / aspect)
  return { width: height * aspect, height }
}

/**
 * The oval the pieces spread out to fill, as half its width and height.
 * It follows the shape of the screen, but very wide and very tall screens
 * are rounded off, or the pieces settle into a thin band or a narrow tower.
 */
function spread(aspect: number) {
  const { width, height } = frame(aspect)
  const x = width / 2
  return { x, y: MathUtils.clamp(height / 2, x * 0.68, x * 1.4) }
}

/**
 * The pieces are sized for a wide screen. On a narrow one they shrink, in
 * a few coarse steps so that dragging a window about does not rebuild
 * them on every frame.
 */
function pieceSize(aspect: number) {
  const fit = frame(aspect).width / 12
  return MathUtils.clamp(Math.round(fit * 10) / 10, 0.8, 1)
}

/**
 * Enough pieces to fill that oval out to the edges of the screen. Narrow
 * screens are mostly phones, so they stop a little short of the full set.
 * Smaller pieces need more of them to cover the same ground.
 */
function pieceCount(aspect: number, sizing: number) {
  const { x, y } = spread(aspect)
  const fit = pieceSize(aspect)
  const size = fit * sizing
  const most = sizing < 1 ? PIECES_LIMIT : fit < 1 ? 36 : PIECES_MAX
  return MathUtils.clamp(Math.round((Math.PI * x * y * 0.42) / (size * size)), 16, most)
}

/**
 * The mark is drawn with two materials. Its face gives off its own
 * off-white and takes no light at all, so it is the logo's colour exactly,
 * whatever colour the lamps are. Its edges are plain and take whatever
 * light falls on them, which is where the colour shows.
 */
const markMaterials = [
  new MeshStandardMaterial({
    color: '#000000',
    roughness: 1,
    metalness: 0,
    emissive: palette.fore,
    emissiveIntensity: 1,
    // The haze that sinks the pieces into the dark leaves the mark alone.
    fog: false,
  }),
  new MeshStandardMaterial({ color: '#a6a6a6', roughness: 0.5, metalness: 0, fog: false }),
]

function lacquer(roughness: number) {
  return new MeshStandardMaterial({
    color: '#161616',
    roughness,
    metalness: 0.55,
    envMapIntensity: 1.6,
  })
}

/**
 * The finishes, all in the two colours. The matte ones only take light. The
 * satin one spreads a nearby light into a wide soft sheen, which is what
 * shows an orb passing. The polished ones mirror the room built in Studio
 * below, and any orb near them as a point of light.
 */
const finishes: Record<PieceFinish, MeshStandardMaterial> = {
  // A shade under the mark's own off-white, so the mark stays the brightest thing in view.
  matteLight: new MeshStandardMaterial({ color: '#bdbdbd', roughness: 0.9, metalness: 0 }),
  matteDark: new MeshStandardMaterial({ color: '#4b4b4b', roughness: 0.95, metalness: 0 }),
  chrome: new MeshStandardMaterial({
    color: palette.fore,
    roughness: 0.1,
    metalness: 1,
    envMapIntensity: 1.5,
  }),
  satin: new MeshStandardMaterial({
    color: '#6a6a6a',
    roughness: 0.38,
    metalness: 0.75,
    envMapIntensity: 1.4,
  }),
  // Black lacquer: dark underneath, with a clear shine on top. The two
  // softer ones are the same lacquer rubbed back a little, then a little more.
  gloss: lacquer(0.09),
  glossSoft: lacquer(0.24),
  glossSofter: lacquer(0.4),
}

/**
 * The lacquer mix, dealt so the duller pieces are spread through the
 * pile: twelve in twenty fully polished, five a little duller, three
 * duller again.
 */
const lacquers: PieceFinish[] = [
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'glossSofter',
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'gloss',
  'glossSofter',
  'gloss',
  'glossSoft',
  'gloss',
  'gloss',
  'glossSoft',
  'gloss',
  'glossSofter',
  'gloss',
  'glossSoft',
]

export default function Scene({ pointer, release, paused, onReady }: Props) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      frameloop={paused ? 'never' : 'always'}
      camera={{ fov: FOV, near: 1, far: 80, position: [0, 0, 16] }}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
        toneMapping: NeutralToneMapping,
      }}
    >
      {/* A haze the colour of the page. The further back a piece sits, the more it fades. */}
      <fog attach="fog" args={[palette.ground, 12, 24]} />
      <Opening />
      <PointerField pointer={pointer} />
      <Framing pointer={pointer} />
      <Studio />
      <Lighting pointer={pointer} />
      <Mood pointer={pointer} />
      <Backdrop pointer={pointer} />
      <Logo pointer={pointer} />
      <Suspense fallback={null}>
        <Physics gravity={[0, 0, 0]} paused={paused}>
          <RigidBody type="fixed" colliders={false}>
            {markHulls.map((points, index) => (
              <ConvexHullCollider key={index} args={[points]} friction={0.2} />
            ))}
          </RigidBody>
          <PointerBody pointer={pointer} />
          <Pieces pointer={pointer} release={release} />
          <Orbs pointer={pointer} />
        </Physics>
      </Suspense>
      <Ready onReady={onReady} />
    </Canvas>
  )
}

/**
 * How the page opens. The mark arrives face on, exactly over the flat
 * logo it replaces, with nothing else in sight. Once the scene has faded
 * in it turns to its resting angle, and only then are the pieces let go
 * and the lights brought up.
 */
const OPENING_HOLD = 1
const OPENING_TURN = 1.5
const OPENING_REVEAL = 1.4

const opening = {
  /** 0 while the mark is face on, 1 once it has turned to rest. */
  turn: 0,
  /** 0 with the orbs and far lights dark, 1 with them fully up. */
  reveal: 0,
  /** Whether the pieces have been let go to fly in. */
  released: false,
}

function Opening() {
  const clock = useRef(0)

  useFrame((_, delta) => {
    if (opening.reveal >= 1) return

    // A slow first few frames, while everything loads, must not skip the sequence on.
    clock.current += Math.min(delta, 1 / 30)

    const turning = MathUtils.clamp((clock.current - OPENING_HOLD) / OPENING_TURN, 0, 1)
    // Eases in and out, so the turn starts gently and settles.
    opening.turn = turning < 0.5 ? 4 * turning ** 3 : 1 - (-2 * turning + 2) ** 3 / 2

    // The pieces set off as the turn is finishing, not after it has stopped dead.
    const letGo = OPENING_HOLD + OPENING_TURN * 0.7
    opening.released = clock.current >= letGo
    opening.reveal = MathUtils.clamp((clock.current - letGo) / OPENING_REVEAL, 0, 1)
  })

  return null
}

/**
 * Pulls the camera back on narrow screens so the cluster always fits, and
 * lets it drift a little with the pointer so the depth shows.
 */
function Framing({ pointer }: { pointer: RefObject<Pointer> }) {
  const fitted = useRef(0)

  useFrame(({ camera, scene, size }, delta) => {
    const aspect = size.width / size.height
    if (aspect !== fitted.current) {
      fitted.current = aspect
      camera.position.z = frame(aspect).height / 2 / Math.tan(MathUtils.degToRad(FOV / 2))
    }

    const tune = settings.get()
    scene.environmentIntensity = tune.reflections

    // The haze starts just in front of the pile and thickens behind it.
    // Switched off, it is pushed out past anything in the scene.
    const haze = scene.fog as Fog | null
    if (haze) {
      haze.near = tune.haze ? camera.position.z - 1.5 : 1e5
      haze.far = tune.haze ? camera.position.z + 6.5 : 1e6
    }

    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 2.5)
    const reach = camera.position.z * 0.085
    camera.position.x = MathUtils.lerp(
      camera.position.x,
      current.active ? current.x * reach * opening.turn : 0,
      ease,
    )
    camera.position.y = MathUtils.lerp(
      camera.position.y,
      current.active ? current.y * reach * opening.turn : 0,
      ease,
    )
    camera.lookAt(0, 0, 0)
  })

  return null
}

/**
 * Reflections come from a few bright panels rendered into an environment
 * map, the way a product photographer lights a dark object. Nothing is
 * downloaded.
 */
function Studio() {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)

  useEffect(() => {
    const room = new ThreeScene()
    const box = new BoxGeometry()
    const materials: MeshBasicMaterial[] = []

    // The walls of the room: a soft sweep from bright at upper left to
    // near black opposite, so a polished face always has a tone to mirror.
    const dome = new SphereGeometry(40, 48, 24)
    const brightest = new Vector3(-0.55, 0.75, 0.35).normalize()
    const towards = new Vector3()
    const positions = dome.getAttribute('position')
    const shades = new Float32Array(positions.count * 3)
    const base = new Color(palette.fore)
    for (let i = 0; i < positions.count; i += 1) {
      towards.fromBufferAttribute(positions, i).normalize()
      const facing = towards.dot(brightest) * 0.5 + 0.5
      const shade = 0.03 + Math.pow(facing, 2.6) * 1.1
      shades[i * 3] = base.r * shade
      shades[i * 3 + 1] = base.g * shade
      shades[i * 3 + 2] = base.b * shade
    }
    dome.setAttribute('color', new BufferAttribute(shades, 3))
    const wall = new MeshBasicMaterial({ vertexColors: true, side: BackSide })
    materials.push(wall)
    room.add(new Mesh(dome, wall))

    const panel = (
      brightness: number,
      position: [number, number, number],
      size: [number, number],
      faceCentre = true,
    ) => {
      const material = new MeshBasicMaterial({
        color: new Color(palette.fore).multiplyScalar(brightness),
        side: DoubleSide,
      })
      const mesh = new Mesh(box, material)
      mesh.position.set(...position)
      mesh.scale.set(size[0], size[1], 0.05)
      if (faceCentre) mesh.lookAt(0, 0, 0)
      else mesh.rotation.x = Math.PI / 2
      materials.push(material)
      room.add(mesh)
    }

    // A big softbox over the viewer's left shoulder. On a polished ball
    // this is the window-shaped highlight.
    panel(7, [-9, 7, 11], [8, 5.5])
    // A tall strip to the right, for the long streak down a pill or a rim.
    panel(9, [10, 1, 8], [0.8, 12])
    // Two strips overhead, lying flat.
    panel(6, [0, 10, 1], [18, 0.7], false)
    panel(4, [0, 10, 6], [18, 0.5], false)
    // A low bounce from the floor and two rim lights behind.
    panel(1.2, [0, -9, 4], [18, 5], false)
    panel(4, [-10, -2, -6], [4, 9])
    panel(3, [9, 6, -7], [6, 4])

    const generator = new PMREMGenerator(gl)
    // Rendered large: polished pieces show this map nearly unblurred.
    const target = generator.fromScene(room, 0.015, 0.1, 100, { size: 512 })
    const previous = scene.environment
    // eslint-disable-next-line react-hooks/immutability -- a three.js scene is set up by assignment
    scene.environment = target.texture
    scene.environmentIntensity = 0.32

    return () => {
      scene.environment = previous
      target.dispose()
      generator.dispose()
      box.dispose()
      dome.dispose()
      for (const material of materials) material.dispose()
    }
  }, [gl, scene])

  return null
}

const pointerTarget = new Vector3()

/** Where the pointer sits on the plane the mark lies in. */
function projectPointer(pointer: Pointer, camera: { position: Vector3 }, out: Vector3) {
  out.set(pointer.x, pointer.y, 0.5).unproject(camera as PerspectiveCamera)
  out.sub(camera.position).normalize()
  const distance = -camera.position.z / out.z
  return out.multiplyScalar(distance).add(camera.position)
}

/**
 * The pointer as the scene feels it: where it is on the mark's plane, how
 * fast it is travelling, and how present it is (0 when it has left, 1
 * when it is over the hero). Worked out once a frame and read by the
 * pieces and the orbs.
 */
const field = { x: 0, y: 0, speed: 0, presence: 0 }

function PointerField({ pointer }: { pointer: RefObject<Pointer> }) {
  const known = useRef(false)

  useFrame(({ camera }, delta) => {
    const { current } = pointer
    const step = Math.max(delta, 1 / 240)

    if (current.active) {
      projectPointer(current, camera, pointerTarget)
      if (known.current) {
        const travelled = Math.hypot(pointerTarget.x - field.x, pointerTarget.y - field.y)
        // Smoothed, so one jumpy frame does not fling everything.
        field.speed = MathUtils.lerp(field.speed, travelled / step, 1 - Math.exp(-step * 12))
      }
      field.x = pointerTarget.x
      field.y = pointerTarget.y
      known.current = true
    } else {
      field.speed = 0
      known.current = false
    }

    field.presence = MathUtils.lerp(field.presence, current.active ? 1 : 0, 1 - Math.exp(-step * 6))
  })

  return null
}

/** How hard the pointer shoves something this far from it. 0 beyond its reach. */
function shove(distance: number) {
  if (distance >= POINTER_REACH || field.presence < 0.01) return 0
  const closeness = 1 - distance / POINTER_REACH
  const sweep = Math.min(field.speed, POINTER_SWEEP_LIMIT) * POINTER_SWEEP
  return closeness * closeness * (settings.get().pointerForce + sweep) * field.presence
}

function Lighting({ pointer }: { pointer: RefObject<Pointer> }) {
  const torch = useRef<PointLight>(null)
  const key = useRef<SpotLight>(null)
  const fill = useRef<DirectionalLight>(null)

  useFrame(({ camera }, delta) => {
    const tune = settings.get()
    if (key.current) key.current.intensity = tune.keyLight
    if (fill.current) fill.current.intensity = tune.fill

    const light = torch.current
    if (!light) return

    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 8)

    if (current.active) {
      projectPointer(current, camera, pointerTarget)
      light.position.x = MathUtils.lerp(light.position.x, pointerTarget.x, ease)
      light.position.y = MathUtils.lerp(light.position.y, pointerTarget.y, ease)
    }
    light.intensity = MathUtils.lerp(
      light.intensity,
      current.active ? 11 * opening.reveal : 0,
      ease * 0.5,
    )
  })

  return (
    <>
      {/* A narrow key light on the mark alone. Everything round it is left in the dark. */}
      <spotLight
        ref={key}
        position={[-6, 8, 11]}
        angle={0.2}
        penumbra={1}
        intensity={defaults.keyLight}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.06}
        shadow-radius={3}
      />
      {/* Just enough from the front to give the dark shapes a face. */}
      <directionalLight ref={fill} position={[-5, 6, 9]} intensity={defaults.fill} />
      {/* A small light carried by the pointer, so what you touch lights up. */}
      <pointLight ref={torch} position={[0, 0, 3]} intensity={0} distance={11} decay={1.5} />
    </>
  )
}

const moodColours = moods.map(
  ({ colours }) => [new Color(colours[0]), new Color(colours[1])] as const,
)
const customColours = [new Color(), new Color()] as const

/**
 * The colours in play right now, eased from one pair to the next, and a
 * flare that jumps to 1 on a click and dies away.
 */
const mood = {
  colours: [moodColours[0]![0].clone(), moodColours[0]![1].clone()] as const,
  flare: 0,
}

/**
 * Changes the colours on a click, and washes the whole pile from behind
 * with the two of them, one from each side, so every dark shape has a
 * coloured edge.
 */
function Mood({ pointer }: { pointer: RefObject<Pointer> }) {
  const left = useRef<DirectionalLight>(null)
  const right = useRef<DirectionalLight>(null)
  const handled = useRef(0)

  useFrame((_, delta) => {
    const tune = settings.get()
    const { presses } = pointer.current
    if (presses !== handled.current) {
      handled.current = presses
      mood.flare = 1
    }

    // A custom pair stays put. Otherwise each click moves one pair on from the chosen start.
    let target = customColours
    if (tune.mood >= 0) {
      target = moodColours[(Math.round(tune.mood) + presses) % moodColours.length]!
    } else {
      customColours[0].set(tune.colourA)
      customColours[1].set(tune.colourB)
    }

    const ease = 1 - Math.exp(-delta * 4)
    mood.colours[0].lerp(target[0], ease)
    mood.colours[1].lerp(target[1], ease)
    mood.flare *= Math.exp(-delta * 2.4)

    if (left.current) {
      left.current.color.copy(mood.colours[0])
      left.current.intensity = tune.wash
    }
    if (right.current) {
      right.current.color.copy(mood.colours[1])
      right.current.intensity = tune.wash
    }
  })

  return (
    <>
      <directionalLight ref={left} position={[-9, 3, -4]} intensity={defaults.wash} />
      <directionalLight ref={right} position={[9, -3, -4]} intensity={defaults.wash} />
    </>
  )
}

/**
 * The mark: hung in the middle. It opens face on, then turns its face up
 * and to the left, and from then on swings a little further towards the
 * pointer. A click knocks it a
 * little further the same way, up and to the left, wherever the click
 * landed, and it rocks back to rest.
 */
function Logo({ pointer }: { pointer: RefObject<Pointer> }) {
  const group = useRef<Group>(null)
  const clock = useRef(0)
  const handled = useRef(0)
  /** How far it leans towards the pointer. */
  const lean = useRef({ x: 0, y: 0 })
  /** How far a click has knocked it off its rest, and how fast it is still turning. */
  const knock = useRef({ x: 0, y: 0, vx: 0, vy: 0 })

  useFrame((_, delta) => {
    const mark = group.current
    if (!mark) return

    const step = Math.min(delta, 1 / 30)
    clock.current += step
    const { current } = pointer
    const turn = knock.current

    if (current.presses !== handled.current) {
      handled.current = current.presses

      // Always the same way: the face tips further up and further left.
      // Not while it is still opening, though.
      if (opening.turn >= 1) {
        turn.vx -= KNOCK
        turn.vy -= KNOCK
      }
    }

    turn.vx += (-turn.x * KNOCK_SPRING - turn.vx * KNOCK_DRAG) * step
    turn.vy += (-turn.y * KNOCK_SPRING - turn.vy * KNOCK_DRAG) * step
    turn.x += turn.vx * step
    turn.y += turn.vy * step

    const ease = 1 - Math.exp(-step * 3)
    lean.current.y = MathUtils.lerp(lean.current.y, current.active ? current.x * 0.13 : 0, ease)
    lean.current.x = MathUtils.lerp(lean.current.x, current.active ? -current.y * 0.1 : 0, ease)

    // Face on to begin with, then round to its resting angle as the page opens.
    const settled = opening.turn
    mark.rotation.set(
      (MARK_TILT.x + lean.current.x) * settled + turn.x,
      (MARK_TILT.y + lean.current.y) * settled + turn.y,
      0,
    )
    mark.position.y = Math.sin(clock.current * 0.7) * 0.035 * settled
    // While face on it sits back by half its depth, which puts its face
    // exactly where the flat logo is, at the same size.
    mark.position.z = (-MARK_DEPTH / 2) * (1 - settled)
  })

  return (
    <group ref={group} position={[0, 0, -MARK_DEPTH / 2]}>
      {/* The mark casts shadows but takes none, so its face stays clean. */}
      <mesh geometry={markGeometry} material={markMaterials} castShadow />
    </group>
  )
}

const pointerPosition = new Vector3(0, 0, 6)

/** An unseen ball under the pointer. It is what shoves the pieces about. */
function PointerBody({ pointer }: { pointer: RefObject<Pointer> }) {
  const body = useRef<RapierRigidBody>(null)

  useFrame(({ camera }, delta) => {
    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 14)

    if (current.active) {
      projectPointer(current, camera, pointerTarget)
      pointerPosition.x = MathUtils.lerp(pointerPosition.x, pointerTarget.x, ease)
      pointerPosition.y = MathUtils.lerp(pointerPosition.y, pointerTarget.y, ease)
    }
    // With no pointer the ball lifts clear of the pieces instead of vanishing.
    pointerPosition.z = MathUtils.lerp(pointerPosition.z, current.active ? 0 : 6, ease * 0.4)

    body.current?.setNextKinematicTranslation(pointerPosition)
  })

  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[0, 0, 6]}>
      <BallCollider args={[POINTER_RADIUS]} />
    </RigidBody>
  )
}

const impulse = new Vector3()
const burstCentre = new Vector3()

/**
 * The loose pieces. Each frame they are drawn towards the mark, held near
 * the plane it hangs in, and carried slowly round it. Scrolling away lets
 * go of them.
 */
function Pieces({ pointer, release }: { pointer: RefObject<Pointer>; release: RefObject<number> }) {
  const aspect = useThree((state) => state.size.width / state.size.height)
  const tune = useSettings()
  const fit = pieceSize(aspect)
  const count =
    tune.count > 0
      ? Math.min(Math.round(tune.count), fit < 1 ? PIECES_NARROW : PIECES_LIMIT)
      : pieceCount(aspect, tune.size)
  const size = fit * tune.size
  const specs = useMemo(() => pieceSpecs.slice(0, count), [count])

  const bodies = useRef<(RapierRigidBody | null)[]>([])
  const clock = useRef(0)
  const handled = useRef(0)

  useFrame(({ camera, size }, delta) => {
    const step = Math.min(delta, 1 / 30)
    clock.current += step

    // Until the mark has turned, the pieces wait where they start, out of frame.
    if (!opening.released) {
      handled.current = pointer.current.presses
      return
    }

    const { pull: gather, clickForce } = settings.get()
    const breath = 1 + Math.sin(clock.current * 0.55) * 0.12
    const pull = MathUtils.lerp(gather * breath, -PUSH, release.current)

    // The pull follows the shape of the screen, so the pieces spread out
    // to fill it instead of bunching into a ball round the mark.
    const { x: reachX, y: reachY } = spread(size.width / size.height)

    // A click or tap knocks back everything near it.
    const burst = pointer.current.presses !== handled.current
    if (burst) {
      handled.current = pointer.current.presses
      projectPointer(pointer.current, camera, burstCentre)
    }

    for (const body of bodies.current) {
      if (!body) continue

      const mass = body.mass()
      const { x, y, z } = body.translation()

      if (burst) {
        const dx = x - burstCentre.x
        const dy = y - burstCentre.y
        const away = Math.hypot(dx, dy) || 1
        if (away < BURST_REACH) {
          const kick = (1 - away / BURST_REACH) * clickForce * mass
          impulse.set((dx / away) * kick, (dy / away) * kick, (z >= 0 ? 1 : -1) * kick * 0.2)
          body.applyImpulse(impulse, true)
          // And sent tumbling, end over end, away from the click.
          impulse.set((-dy / away) * kick * 0.35, (dx / away) * kick * 0.35, 0)
          body.applyTorqueImpulse(impulse, true)
        }
      }

      // Straight out from the centre, measured against the screen's proportions.
      const slopeX = x / (reachX * reachX)
      const slopeY = y / (reachY * reachY)
      const slope = Math.hypot(slopeX, slopeY) || 1
      const nx = slopeX / slope
      const ny = slopeY / slope
      // 1 at the edge of the screen.
      const out = Math.hypot(x / reachX, y / reachY)

      // The pull eases off towards the middle, so the pieces round the
      // mark rest against it lightly and are easy to push about.
      let inward = pull > 0 ? pull * MathUtils.clamp(out, 0.3, 1.1) : pull
      if (out > LEASH) inward += (out - LEASH) * 40

      impulse.set(-nx * inward - ny * SWIRL, -ny * inward + nx * SWIRL, -z * FLATTEN)

      // The pointer shoves from a distance, harder the faster it moves.
      const px = x - field.x
      const py = y - field.y
      const apart = Math.hypot(px, py) || 1
      const pressure = shove(apart)
      if (pressure > 0) {
        impulse.x += (px / apart) * pressure
        impulse.y += (py / apart) * pressure
      }

      body.applyImpulse(impulse.multiplyScalar(mass * step), true)
    }
  })

  /**
   * Two things have just touched. If they met hard enough, ring the piece.
   * Physics reports a meeting of two pieces to each of them, so only the
   * one it lists first speaks. The pointer and the orbs are silent.
   */
  const strike = (payload: CollisionEnterPayload, index: number) => {
    const piece = payload.target.rigidBody
    const other = payload.other.rigidBody
    if (!piece || !other) return
    if (other.isKinematic() || (other.userData as { silent?: boolean } | undefined)?.silent) return
    if (other.isDynamic() && other.handle < piece.handle) return

    const mine = piece.linvel()
    const theirs = other.linvel()
    const speed = Math.hypot(mine.x - theirs.x, mine.y - theirs.y, mine.z - theirs.z)
    if (speed < CLINK_FROM) return

    const strength = Math.min(1, (speed - CLINK_FROM) / (CLINK_FULL - CLINK_FROM))
    const spec = pieceSpecs[index]!
    // Each piece keeps its own note, the bigger ones a little lower. The mark rings lower still.
    const note = notes[index % notes.length]! * (1.3 - spec.scale * 0.35)
    const { x } = piece.translation()
    sound.clink(strength, other.isFixed() ? note * 0.62 : note, x / 8)
  }

  return specs.map((spec, index) => {
    const shape = tune.shape === 'mixed' ? spec.shape : tune.shape
    const finish =
      tune.finish === 'mixed'
        ? spec.finish
        : tune.finish === 'lacquer'
          ? lacquers[index % lacquers.length]!
          : tune.finish
    const { geometry, bounds } = pieces[shape]
    const scale = spec.scale * size

    return (
      <RigidBody
        // A new shape or size means new collision shapes, so the piece is rebuilt.
        key={`${index}-${shape}-${scale.toFixed(3)}`}
        ref={(body) => {
          bodies.current[index] = body
        }}
        colliders={bounds.kind === 'hull' ? 'hull' : false}
        position={spec.position}
        rotation={spec.rotation}
        linearDamping={1.5}
        angularDamping={0.55}
        friction={0.2}
        restitution={0.3}
        canSleep={false}
        onCollisionEnter={(payload) => strike(payload, index)}
      >
        <mesh
          geometry={geometry}
          material={finishes[finish]}
          scale={scale}
          castShadow
          // A mirror shows no shadow, only a ragged edge where one would fall.
          receiveShadow={finish === 'matteLight' || finish === 'matteDark'}
        />
        <Bounds bounds={bounds} scale={scale} />
      </RigidBody>
    )
  })
}

/** The simple solid physics uses for a ring or a disc. Every other piece gets a hull from its mesh. */
function Bounds({ bounds, scale }: { bounds: PieceBounds; scale: number }) {
  if (bounds.kind === 'hull') return null

  return (
    <CylinderCollider
      args={[bounds.halfDepth * scale, bounds.radius * scale]}
      rotation={[Math.PI / 2, 0, 0]}
    />
  )
}

type OrbSpec = {
  /** Where it lives and how far it roams, as fractions of the oval the pieces fill. */
  home: [number, number]
  roam: [number, number]
  /** How fast it wanders across and up, in radians a second. */
  pace: [number, number]
  phase: number
  /** How far in front of the mark's plane it rides. The pile reaches to about 1. */
  depth: number
  size: number
  power: number
  /** Which of the two colours in play it takes. */
  colour: 0 | 1
}

const orbSpecs: OrbSpec[] = [
  {
    home: [-0.46, 0.26],
    roam: [0.4, 0.3],
    pace: [0.13, 0.19],
    phase: 0.4,
    depth: 1.2,
    size: 0.13,
    power: 1,
    colour: 0,
  },
  {
    home: [0.48, -0.28],
    roam: [0.36, 0.32],
    pace: [0.11, 0.16],
    phase: 2.1,
    depth: 0.9,
    size: 0.16,
    power: 1.2,
    colour: 1,
  },
  {
    home: [0.05, 0.1],
    roam: [0.62, 0.44],
    pace: [0.07, 0.1],
    phase: 4,
    depth: 0.5,
    size: 0.18,
    power: 1.4,
    colour: 0,
  },
  {
    home: [0.4, 0.42],
    roam: [0.4, 0.28],
    pace: [0.15, 0.12],
    phase: 5.3,
    depth: 1.4,
    size: 0.1,
    power: 0.8,
    colour: 1,
  },
  {
    home: [-0.42, -0.4],
    roam: [0.44, 0.3],
    pace: [0.09, 0.14],
    phase: 1.2,
    depth: 0.7,
    size: 0.15,
    power: 1.1,
    colour: 1,
  },
]

/**
 * A soft round glow, used for every orb. Each pixel is worked out here
 * from its distance to the centre. Drawing it as a canvas gradient is
 * shorter, but Safari dithers those, and enlarged to the size of a glow
 * the dither shows as a scatter of coloured dots.
 */
function makeGlow(size = 256) {
  const pixels = new Uint8Array(size * size * 4)
  const middle = (size - 1) / 2

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.min(1, Math.hypot(x - middle, y - middle) / middle)
      // A bright core, then a long tail that reaches nothing exactly at the edge.
      const core = Math.exp(-distance * distance * 34) * 0.6
      const tail = Math.pow(1 - distance, 2.4) * 0.4
      const at = (y * size + x) * 4
      pixels[at] = pixels[at + 1] = pixels[at + 2] = 255
      pixels[at + 3] = Math.round((core + tail) * 255)
    }
  }

  const texture = new DataTexture(pixels, size, size, RGBAFormat)
  texture.magFilter = LinearFilter
  texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

const glowTexture = makeGlow()

const glowing = {
  map: glowTexture,
  blending: AdditiveBlending,
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  fog: false,
} as const

/**
 * What each orb is drawn with: a bright core, a glow round it, and a wide
 * faint haze. The haze ignores whatever is in front of it, the way light
 * hanging in the air does, so an orb tucked behind a piece still shows.
 */
const orbLooks = orbSpecs.map((spec) => {
  const colour = moods[0].colours[spec.colour]
  return {
    core: new MeshBasicMaterial({ color: colour, toneMapped: false, fog: false }),
    glow: new SpriteMaterial({ ...glowing, color: colour }),
    haze: new SpriteMaterial({ ...glowing, color: colour, depthTest: false, opacity: 0.32 }),
  }
})

const orbGeometry = new SphereGeometry(1, 24, 16)
const orbTarget = new Vector3()
const white = new Color('#ffffff')

/**
 * Small coloured lights that find their way through the pile. They are
 * solid, so they slip between the pieces and never through them, and each
 * one lights whatever it is passing. They shy from the pointer, scatter on
 * a click and flare as the colours change.
 */
function Orbs({ pointer }: { pointer: RefObject<Pointer> }) {
  const aspect = useThree((state) => state.size.width / state.size.height)
  // Every light costs a little on every pixel, so phones get three at most.
  const wanted = Math.round(useSettings().orbs)
  const count = MathUtils.clamp(wanted, 0, pieceSize(aspect) < 1 ? 3 : orbSpecs.length)

  const bodies = useRef<(RapierRigidBody | null)[]>([])
  const lights = useRef<(PointLight | null)[]>([])
  const cores = useRef<(Mesh | null)[]>([])
  const glows = useRef<(Sprite | null)[]>([])
  const hazes = useRef<(Sprite | null)[]>([])
  const clock = useRef(0)
  const handled = useRef(0)

  useFrame(({ size }, delta) => {
    const step = Math.min(delta, 1 / 30)
    clock.current += step
    const time = clock.current

    const { x: reachX, y: reachY } = spread(size.width / size.height)

    const burst = pointer.current.presses !== handled.current
    if (burst) handled.current = pointer.current.presses
    const { orbLight, clickForce } = settings.get()

    for (let index = 0; index < count; index += 1) {
      const spec = orbSpecs[index]!
      const look = orbLooks[index]!
      const body = bodies.current[index]
      if (!body) continue

      const mass = body.mass()
      const { x, y, z } = body.translation()

      orbTarget.set(
        reachX * (spec.home[0] + spec.roam[0] * Math.sin(time * spec.pace[0] + spec.phase)),
        reachY * (spec.home[1] + spec.roam[1] * Math.cos(time * spec.pace[1] + spec.phase * 1.7)),
        spec.depth + Math.sin(time * 0.4 + spec.phase) * 0.25,
      )

      const px = x - field.x
      const py = y - field.y
      const apart = Math.hypot(px, py) || 1

      if (burst && apart < BURST_REACH) {
        const kick = (1 - apart / BURST_REACH) * clickForce * 0.6 * mass
        impulse.set((px / apart) * kick, (py / apart) * kick, 0)
        body.applyImpulse(impulse, true)
      }

      // Drawn on to wherever it is wandering to, and pushed off by the pointer.
      const pressure = shove(apart) * 0.8
      impulse.set(
        (orbTarget.x - x) * ORB_SPRING + (px / apart) * pressure,
        (orbTarget.y - y) * ORB_SPRING + (py / apart) * pressure,
        (orbTarget.z - z) * ORB_SPRING * 2,
      )
      body.applyImpulse(impulse.multiplyScalar(mass * step), true)

      // The colour follows the mood. The core stays close to white, as a lamp does.
      const colour = mood.colours[spec.colour]
      look.core.color.copy(colour).lerp(white, 0.6)
      look.glow.color.copy(colour)
      look.haze.color.copy(colour)

      // A slow flicker, each orb out of step with the others, and a flare on a click.
      const flicker = 0.86 + Math.sin(time * 1.3 + spec.phase * 3) * 0.14
      const flare = 1 + mood.flare * 1.8
      const light = lights.current[index]
      if (light) {
        light.color.copy(colour)
        light.intensity = orbLight * spec.power * flicker * flare * opening.reveal
      }
      // Everything about an orb grows from nothing as the page opens.
      const shown = opening.reveal
      cores.current[index]?.scale.setScalar(spec.size * shown)
      glows.current[index]?.scale.setScalar(
        spec.size * 12 * flicker * (1 + mood.flare * 0.5) * shown,
      )
      hazes.current[index]?.scale.setScalar((4.5 + spec.power * 2) * (1 + mood.flare * 0.4) * shown)
    }
  })

  return orbSpecs.slice(0, count).map((spec, index) => {
    const look = orbLooks[index]!

    return (
      <RigidBody
        key={index}
        ref={(body) => {
          bodies.current[index] = body
        }}
        colliders={false}
        position={[spec.home[0] * 14, spec.home[1] * 14, spec.depth]}
        linearDamping={2.6}
        angularDamping={2}
        friction={0}
        restitution={0.4}
        canSleep={false}
        userData={{ silent: true }}
      >
        <BallCollider args={[spec.size + ORB_MARGIN]} />
        <mesh
          ref={(mesh) => {
            cores.current[index] = mesh
          }}
          geometry={orbGeometry}
          material={look.core}
          scale={0}
        />
        <sprite
          ref={(sprite) => {
            glows.current[index] = sprite
          }}
          material={look.glow}
          scale={0}
        />
        <sprite
          ref={(sprite) => {
            hazes.current[index] = sprite
          }}
          material={look.haze}
          scale={0}
          renderOrder={2}
        />
        <pointLight
          ref={(light) => {
            lights.current[index] = light
          }}
          color={moods[0].colours[spec.colour]}
          intensity={0}
          distance={ORB_REACH}
          decay={2}
        />
      </RigidBody>
    )
  })
}

type Mote = {
  /** Where it sits across the view, -1 to 1 each way. */
  at: [number, number]
  /** How far behind the mark's plane. */
  depth: number
  size: number
  colour: 0 | 1
  phase: number
}

const motes: Mote[] = (() => {
  const random = seeded(29)

  return Array.from({ length: 22 }, (_, index) => ({
    at: [random() * 2 - 1, random() * 2 - 1],
    // More of them near than far.
    depth: 3.5 + random() * random() * 13,
    size: 0.75 + random() * 1.5,
    colour: index % 2 === 0 ? 0 : 1,
    phase: random() * Math.PI * 2,
  }))
})()

const moteLooks = motes.map(
  (mote) => new SpriteMaterial({ ...glowing, color: moods[0].colours[mote.colour], opacity: 0 }),
)
const moteState = motes.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }))

/**
 * Lights hanging well behind the pile. They light nothing and touch
 * nothing. They are there for depth: the further back one is, the less
 * it moves as the view shifts or a click goes off, so the scene reads as
 * deep.
 */
function Backdrop({ pointer }: { pointer: RefObject<Pointer> }) {
  const aspect = useThree((state) => state.size.width / state.size.height)
  const count = pieceSize(aspect) < 1 ? 12 : motes.length

  const sprites = useRef<(Sprite | null)[]>([])
  const clock = useRef(0)
  const handled = useRef(0)

  useFrame(({ camera, size }, delta) => {
    const step = Math.min(delta, 1 / 30)
    clock.current += step
    const time = clock.current

    const view = frame(size.width / size.height)
    const burst = pointer.current.presses !== handled.current
    if (burst) handled.current = pointer.current.presses
    const brightness = settings.get().backdrop

    for (let index = 0; index < count; index += 1) {
      const mote = motes[index]!
      const look = moteLooks[index]!
      const drift = moteState[index]!
      const sprite = sprites.current[index]
      if (!sprite) continue

      // The view widens with distance, so a far mote needs to sit further out to fill it.
      const widening = (camera.position.z + mote.depth) / camera.position.z
      const homeX = mote.at[0] * (view.width / 2) * widening * 1.1
      const homeY = mote.at[1] * (view.height / 2) * widening * 1.1
      const nearness = 1 / (1 + mote.depth * 0.22)

      if (burst) {
        // Pushed away from the click, as it appears from the camera. Near ones go further.
        const px = (homeX + drift.x) / widening - field.x
        const py = (homeY + drift.y) / widening - field.y
        const apart = Math.hypot(px, py) || 1
        const kick = 7 * nearness * Math.max(0.25, 1 - apart / 14)
        drift.vx += (px / apart) * kick
        drift.vy += (py / apart) * kick
      }

      drift.vx += (-drift.x * 3 - drift.vx * 2.2) * step
      drift.vy += (-drift.y * 3 - drift.vy * 2.2) * step
      drift.x += drift.vx * step
      drift.y += drift.vy * step

      sprite.position.set(
        homeX + drift.x + Math.sin(time * 0.11 + mote.phase) * 0.6,
        homeY + drift.y + Math.cos(time * 0.09 + mote.phase * 1.3) * 0.45,
        -mote.depth,
      )

      const twinkle = 0.78 + Math.sin(time * 0.9 + mote.phase * 2) * 0.22
      sprite.scale.setScalar(mote.size * (1 + mood.flare * 0.3))
      look.color.copy(mood.colours[mote.colour])
      // Fainter with distance, the way lights are through haze.
      const strength = (0.25 + nearness * 0.9) * twinkle * (1 + mood.flare * 0.5)
      look.opacity = MathUtils.clamp(strength * brightness, 0, 1) * opening.reveal
    }
  })

  return motes.slice(0, count).map((mote, index) => (
    <sprite
      key={index}
      ref={(sprite) => {
        sprites.current[index] = sprite
      }}
      material={moteLooks[index]}
      position={[0, 0, -mote.depth]}
      scale={mote.size}
    />
  ))
}

/** Tells the page once the first frames are on screen. */
function Ready({ onReady }: { onReady: () => void }) {
  const frames = useRef(0)

  useFrame(() => {
    frames.current += 1
    if (frames.current === 2) onReady()
  })

  return null
}
