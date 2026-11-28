'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  BallCollider,
  CapsuleCollider,
  ConvexHullCollider,
  CylinderCollider,
  Physics,
  RigidBody,
  type RapierRigidBody,
} from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  Color,
  DoubleSide,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  Scene as ThreeScene,
  SphereGeometry,
  Vector3,
  type Group,
  type PerspectiveCamera,
  type PointLight,
} from 'three'

import { palette } from '@/lib/palette'

import {
  MARK_TILT,
  markGeometry,
  markHulls,
  pieces,
  pieceSpecs,
  PIECES_MAX,
  type PieceBounds,
  type PieceFinish,
} from './geometry'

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

const PULL = 15
const PUSH = 8
/** How far past the edge of the screen a released piece may drift, as a multiple of the frame. */
const LEASH = 1.9
const SWIRL = 0.5
/** How firmly the pieces are held to the mark's depth. Low enough that they pile two deep. */
const FLATTEN = 5
const POINTER_RADIUS = 1.4
const BURST_REACH = 7
const BURST_FORCE = 9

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
 */
function pieceCount(aspect: number) {
  const { x, y } = spread(aspect)
  const size = pieceSize(aspect)
  const most = size < 1 ? 30 : PIECES_MAX
  return MathUtils.clamp(Math.round((Math.PI * x * y * 0.33) / (size * size)), 14, most)
}

const markMaterial = new MeshStandardMaterial({
  color: palette.fore,
  roughness: 0.5,
  metalness: 0,
})

/**
 * Five finishes in the two colours. The matte ones only take light; the
 * polished ones mirror the room built in Studio below.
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
  darkChrome: new MeshStandardMaterial({
    color: '#5c5c5c',
    roughness: 0.12,
    metalness: 1,
    envMapIntensity: 1.7,
  }),
  // Black lacquer: dark underneath, with a clear shine on top.
  gloss: new MeshStandardMaterial({
    color: '#161616',
    roughness: 0.09,
    metalness: 0.55,
    envMapIntensity: 1.6,
  }),
}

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
      <Framing pointer={pointer} />
      <Studio />
      <Lighting pointer={pointer} />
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
        </Physics>
      </Suspense>
      <Ready onReady={onReady} />
    </Canvas>
  )
}

/**
 * Pulls the camera back on narrow screens so the cluster always fits, and
 * lets it drift a little with the pointer so the depth shows.
 */
function Framing({ pointer }: { pointer: RefObject<Pointer> }) {
  const fitted = useRef(0)

  useFrame(({ camera, size }, delta) => {
    const aspect = size.width / size.height
    if (aspect !== fitted.current) {
      fitted.current = aspect
      camera.position.z = frame(aspect).height / 2 / Math.tan(MathUtils.degToRad(FOV / 2))
    }

    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 2.5)
    const reach = camera.position.z * 0.085
    camera.position.x = MathUtils.lerp(
      camera.position.x,
      current.active ? current.x * reach : 0,
      ease,
    )
    camera.position.y = MathUtils.lerp(
      camera.position.y,
      current.active ? current.y * reach : 0,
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
    scene.environmentIntensity = 0.7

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

function Lighting({ pointer }: { pointer: RefObject<Pointer> }) {
  const torch = useRef<PointLight>(null)

  useFrame(({ camera }, delta) => {
    const light = torch.current
    if (!light) return

    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 8)

    if (current.active) {
      projectPointer(current, camera, pointerTarget)
      light.position.x = MathUtils.lerp(light.position.x, pointerTarget.x, ease)
      light.position.y = MathUtils.lerp(light.position.y, pointerTarget.y, ease)
    }
    light.intensity = MathUtils.lerp(light.intensity, current.active ? 9 : 0, ease * 0.5)
  })

  return (
    <>
      {/* A wide, soft-edged key light: bright on the mark, falling away towards the corners. */}
      <spotLight
        position={[-6, 8, 11]}
        angle={0.62}
        penumbra={1}
        intensity={900}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.06}
        shadow-radius={3}
      />
      <directionalLight position={[7, -3, -5]} intensity={1.1} />
      {/* A small light carried by the pointer, so what you touch lights up. */}
      <pointLight ref={torch} position={[0, 0, 3]} intensity={0} distance={11} decay={1.5} />
    </>
  )
}

/**
 * The mark: hung in the middle with its face turned up and to the left,
 * and swinging a little further towards the pointer.
 */
function Logo({ pointer }: { pointer: RefObject<Pointer> }) {
  const group = useRef<Group>(null)
  const clock = useRef(0)

  useFrame((_, delta) => {
    const mark = group.current
    if (!mark) return

    clock.current += delta
    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 3)
    const turnY = MARK_TILT.y + (current.active ? current.x * 0.13 : 0)
    const turnX = MARK_TILT.x + (current.active ? -current.y * 0.1 : 0)

    mark.rotation.y = MathUtils.lerp(mark.rotation.y, turnY, ease)
    mark.rotation.x = MathUtils.lerp(mark.rotation.x, turnX, ease)
    mark.position.y = Math.sin(clock.current * 0.7) * 0.035
  })

  return (
    <group ref={group} rotation={[MARK_TILT.x, MARK_TILT.y, 0]}>
      {/* The mark casts shadows but takes none, so its face stays clean. */}
      <mesh geometry={markGeometry} material={markMaterial} castShadow />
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
  const count = pieceCount(aspect)
  const size = pieceSize(aspect)
  const specs = useMemo(() => pieceSpecs.slice(0, count), [count])

  const bodies = useRef<(RapierRigidBody | null)[]>([])
  const clock = useRef(0)
  const handled = useRef(0)

  useFrame(({ camera, size }, delta) => {
    const step = Math.min(delta, 1 / 30)
    clock.current += step

    const breath = 1 + Math.sin(clock.current * 0.55) * 0.12
    const pull = MathUtils.lerp(PULL * breath, -PUSH, release.current)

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
          const kick = (1 - away / BURST_REACH) * BURST_FORCE * mass
          impulse.set((dx / away) * kick, (dy / away) * kick, (z >= 0 ? 1 : -1) * kick * 0.25)
          body.applyImpulse(impulse, true)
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
      body.applyImpulse(impulse.multiplyScalar(mass * step), true)
    }
  })

  return specs.map((spec, index) => {
    const { geometry, bounds } = pieces[spec.shape]
    const scale = spec.scale * size

    return (
      <RigidBody
        // A new size means new collision shapes, so the piece is rebuilt.
        key={`${index}-${size}`}
        ref={(body) => {
          bodies.current[index] = body
        }}
        colliders={bounds.kind === 'hull' ? 'hull' : false}
        position={spec.position}
        rotation={spec.rotation}
        linearDamping={2.6}
        angularDamping={1.1}
        friction={0.2}
        restitution={0.1}
        canSleep={false}
      >
        <mesh
          geometry={geometry}
          material={finishes[spec.finish]}
          scale={scale}
          castShadow
          // A mirror shows no shadow, only a ragged edge where one would fall.
          receiveShadow={spec.finish === 'matteLight' || spec.finish === 'matteDark'}
        />
        <Bounds bounds={bounds} scale={scale} />
      </RigidBody>
    )
  })
}

/** The simple solid physics uses for a round piece. Cut pieces get a hull from their mesh. */
function Bounds({ bounds, scale }: { bounds: PieceBounds; scale: number }) {
  switch (bounds.kind) {
    case 'ball':
      return <BallCollider args={[bounds.radius * scale]} />
    case 'capsule':
      return <CapsuleCollider args={[bounds.halfLength * scale, bounds.radius * scale]} />
    case 'cylinder':
      return (
        <CylinderCollider
          args={[bounds.halfDepth * scale, bounds.radius * scale]}
          rotation={[Math.PI / 2, 0, 0]}
        />
      )
    case 'hull':
      return null
  }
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
