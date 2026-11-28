'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  BallCollider,
  ConvexHullCollider,
  Physics,
  RigidBody,
  type RapierRigidBody,
} from '@react-three/rapier'
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react'
import {
  BoxGeometry,
  Color,
  DoubleSide,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  Scene as ThreeScene,
  Vector3,
  type Group,
  type PerspectiveCamera,
  type PointLight,
} from 'three'

import { palette } from '@/lib/palette'

import {
  markGeometry,
  markHulls,
  pieceGeometries,
  pieceSpecs,
  PIECES_COMPACT,
  PIECES_FULL,
  type PieceSpec,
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
  compact: boolean
  onReady: () => void
}

const FOV = 32
/** How much of the scene must fit in frame, in scene units. */
const FRAME_HEIGHT = 8.6
const FRAME_WIDTH = 7.4

const PULL = 15
const PUSH = 7
const LEASH = 8.5
const SWIRL = 0.55
const FLATTEN = 14
const POINTER_RADIUS = 0.8
const BURST_REACH = 3.4
const BURST_FORCE = 11

const lightMaterial = new MeshStandardMaterial({
  color: palette.fore,
  roughness: 0.5,
  metalness: 0,
})

// The dark pieces sit a shade or two up from the page, so they still catch the light.
const darkMaterial = new MeshStandardMaterial({
  color: '#4a4a4a',
  roughness: 0.4,
  metalness: 0.1,
})

const darkerMaterial = new MeshStandardMaterial({
  color: '#303030',
  roughness: 0.28,
  metalness: 0.3,
})

const pieceMaterials = { light: lightMaterial, dark: darkMaterial, darker: darkerMaterial }

export default function Scene({ pointer, release, paused, compact, onReady }: Props) {
  const specs = useMemo(() => pieceSpecs(compact ? PIECES_COMPACT : PIECES_FULL), [compact])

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
          <Pieces specs={specs} pointer={pointer} release={release} />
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
      const height = Math.max(FRAME_HEIGHT, FRAME_WIDTH / aspect)
      camera.position.z = height / 2 / Math.tan(MathUtils.degToRad(FOV / 2))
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

    const panel = (
      brightness: number,
      position: [number, number, number],
      scale: [number, number, number],
    ) => {
      const material = new MeshBasicMaterial({
        color: new Color(palette.fore).multiplyScalar(brightness),
        side: DoubleSide,
      })
      const mesh = new Mesh(box, material)
      mesh.position.set(...position)
      mesh.scale.set(...scale)
      mesh.lookAt(0, 0, 0)
      materials.push(material)
      room.add(mesh)
    }

    panel(9, [-6, 7, 6], [9, 3, 0.1])
    panel(5, [8, 2, 5], [3, 8, 0.1])
    panel(2.5, [0, -7, 4], [12, 2, 0.1])
    panel(3, [-9, -1, -4], [4, 8, 0.1])
    panel(1.2, [0, 0, 12], [6, 6, 0.1])

    const generator = new PMREMGenerator(gl)
    const target = generator.fromScene(room, 0.03)
    const previous = scene.environment
    // eslint-disable-next-line react-hooks/immutability -- a three.js scene is set up by assignment
    scene.environment = target.texture
    scene.environmentIntensity = 0.7

    return () => {
      scene.environment = previous
      target.dispose()
      generator.dispose()
      box.dispose()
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
    light.intensity = MathUtils.lerp(light.intensity, current.active ? 4.5 : 0, ease * 0.5)
  })

  return (
    <>
      {/* A narrow key light, so the cluster falls away into the dark at its edges. */}
      <spotLight
        position={[-6, 8, 9]}
        angle={0.36}
        penumbra={1}
        intensity={740}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
        shadow-radius={3}
      />
      <directionalLight position={[7, -3, -5]} intensity={1.1} />
      {/* A small light carried by the pointer, so what you touch lights up. */}
      <pointLight ref={torch} position={[0, 0, 2.4]} intensity={0} distance={8} decay={1.6} />
    </>
  )
}

/** The mark: hung in the middle, turning a little towards the pointer. */
function Logo({ pointer }: { pointer: RefObject<Pointer> }) {
  const group = useRef<Group>(null)
  const clock = useRef(0)

  useFrame((_, delta) => {
    const mark = group.current
    if (!mark) return

    clock.current += delta
    const { current } = pointer
    const ease = 1 - Math.exp(-delta * 3)
    const turnY = current.active ? current.x * 0.22 : 0
    const turnX = current.active ? -current.y * 0.16 : 0

    mark.rotation.y = MathUtils.lerp(mark.rotation.y, turnY, ease)
    mark.rotation.x = MathUtils.lerp(mark.rotation.x, turnX, ease)
    mark.position.y = Math.sin(clock.current * 0.7) * 0.035
  })

  return (
    <group ref={group}>
      {/* The mark casts shadows but takes none, so its face stays clean. */}
      <mesh geometry={markGeometry} material={lightMaterial} castShadow />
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
function Pieces({
  specs,
  pointer,
  release,
}: {
  specs: PieceSpec[]
  pointer: RefObject<Pointer>
  release: RefObject<number>
}) {
  const bodies = useRef<(RapierRigidBody | null)[]>([])
  const clock = useRef(0)
  const handled = useRef(0)

  useFrame(({ camera }, delta) => {
    const step = Math.min(delta, 1 / 30)
    clock.current += step

    const breath = 1 + Math.sin(clock.current * 0.55) * 0.12
    const pull = MathUtils.lerp(PULL * breath, -PUSH, release.current)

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

      const distance = Math.hypot(x, y) || 1
      const nx = x / distance
      const ny = y / distance

      let inward = pull
      if (distance > LEASH) inward += (distance - LEASH) * 6

      impulse.set(-nx * inward - ny * SWIRL, -ny * inward + nx * SWIRL, -z * FLATTEN)
      body.applyImpulse(impulse.multiplyScalar(mass * step), true)
    }
  })

  return specs.map((spec, index) => (
    <RigidBody
      key={index}
      ref={(body) => {
        bodies.current[index] = body
      }}
      colliders="hull"
      position={spec.position}
      rotation={spec.rotation}
      linearDamping={2.6}
      angularDamping={1.1}
      friction={0.2}
      restitution={0.1}
      canSleep={false}
    >
      <mesh
        geometry={pieceGeometries[spec.shape]}
        material={pieceMaterials[spec.tone]}
        castShadow
        receiveShadow
      />
    </RigidBody>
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
