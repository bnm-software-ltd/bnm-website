'use client'

import { Canvas, useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import {
  AdditiveBlending,
  Color,
  MathUtils,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  SpriteMaterial,
  Vector2,
  Vector3,
  type DirectionalLight,
  type Group,
  type InstancedMesh,
  type Mesh,
  type PerspectiveCamera,
  type PointLight,
  type Sprite,
} from 'three'

import { MARK_HEIGHT, MARK_TILT, markGeometry } from '@/components/hero/geometry'
import { makeGlow } from '@/components/hero/glow'
import { moods, settings } from '@/components/hero/settings'
import { markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

import { music } from './score'
import {
  centreAt,
  FLIGHT,
  insideMaterial,
  lightAt,
  mouth,
  mouthGeometry,
  mouthMaterial,
  RADIUS,
  SHARD_BEHIND,
  SHARD_SPAN,
  shardGeometries,
  shardMaterial,
  shards,
  uniforms,
  viewGeometry,
} from './tunnel'

/** What the page tells the scene, written by the section and read every frame. */
export type Journey = {
  /** How far the section has come up into view before it holds, 0 to 1. */
  enter: number
  /** How far the page has scrolled through the section while it holds, 0 to 1. */
  progress: number
  /** The pointer over the section, -1 to 1 each way, y upwards. */
  x: number
  y: number
  active: boolean
  /** Counts clicks and taps. */
  presses: number
}

type Props = {
  journey: RefObject<Journey>
  paused: boolean
  onReady: () => void
}

const FOV = 32
/** How wide the view opens once inside, which is most of what makes it feel fast. */
const FOV_INSIDE = 68

/**
 * The scroll, divided up. The mark turns once round. Before it has
 * finished it starts to tip its top towards the camera, the camera closes
 * in, and at CROSS it passes through the top. The rest is the tunnel,
 * which fades out to the page just before the section lets go.
 */
const TURN_TO = 0.36
const TIP_FROM = 0.2
const TIP_TO = 0.445
const CROSS = 0.46
const EXIT_FROM = 0.9
const EXIT_TO = 0.985

/** How fast the wall streams past with the page still, in scene units a second. */
const CRUISE = 9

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

/** The shards, sorted by which splinter each one is. */
const shardSets = shardGeometries.map((_, shape) => shards.filter((shard) => shard.shape === shape))

const smooth = (t: number) => {
  const x = MathUtils.clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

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
const offset = new Vector3()
const place = new Vector3()
const ahead = new Vector3()
const middle = new Vector2()
const dummy = new Object3D()
const glowColour = new Color()

/** How wide the mark is, which is what has to fit across a narrow screen. */
const MARK_WIDTH = (markSize.width / markSize.height) * MARK_HEIGHT

function Flight({ journey }: { journey: RefObject<Journey> }) {
  const mark = useRef<Group>(null)
  const body = useRef<Mesh>(null)
  const frame = useRef<Group>(null)
  const opening = useRef<Mesh>(null)
  const view = useRef<Mesh>(null)
  const glow = useRef<Sprite>(null)
  const spill = useRef<PointLight>(null)
  const rims = useRef<(DirectionalLight | null)[]>([])
  const sets = useRef<(InstancedMesh | null)[]>([])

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
    told: 0,
  })

  useFrame(({ camera, size }, delta) => {
    const s = state.current
    const group = mark.current
    const tube = frame.current
    if (!group || !tube) return

    const step = Math.min(delta, 1 / 20)
    s.clock += step
    const { current } = journey

    // How fast the page is being scrolled, for the sound.
    const moved = Math.abs(current.progress - s.target) / step
    s.target = current.progress
    s.rush = MathUtils.lerp(s.rush, Math.min(1, moved / 0.45), 1 - Math.exp(-step * 5))

    // The scene follows the scroll a moment behind, which takes the steps out of a mouse wheel.
    const follow = 1 - Math.exp(-step * 7)
    s.progress = MathUtils.lerp(s.progress, current.progress, follow)
    s.enter = MathUtils.lerp(s.enter, current.enter, follow)
    const p = s.progress

    if (current.presses !== s.handled) {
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
    const inside = p >= CROSS || gap < 0.04

    // The mark. It starts as it hangs in the hero and goes once round, ending face on.
    const yaw = MathUtils.lerp(MARK_TILT.y - (1 - s.enter) * 0.7, Math.PI * 2, turned)
    const pitch = MathUtils.lerp(MARK_TILT.x, Math.PI / 2, tipped)
    group.rotation.set(pitch, yaw, 0)

    // As it tips, it is moved so the middle of its top comes to the middle of the view.
    offset.copy(mouthCentre).applyEuler(group.rotation)
    group.position.copy(offset).multiplyScalar(-tipped)
    group.position.y += Math.sin(s.clock * 0.7) * 0.035 * (1 - tipped) - (1 - s.enter) * 0.8
    group.scale.setScalar(0.86 + 0.14 * s.enter)
    group.updateWorldMatrix(true, true)

    uniforms.uToTunnel.value.copy(tube.matrixWorld).invert()

    const lens = camera as PerspectiveCamera
    let depth = 0
    let travelled = 0
    let fov = FOV

    if (inside) {
      travelled = (Math.max(0, p - CROSS) / (1 - CROSS)) * FLIGHT
      depth = smooth(travelled / 22)

      // Down the middle of the tube, wherever that has wandered to, looking at where it goes next.
      centreAt(travelled, middle)
      tube.localToWorld(place.set(middle.x, middle.y, travelled))
      centreAt(travelled + 7, middle)
      tube.localToWorld(ahead.set(middle.x, middle.y, travelled + 7))

      // The pointer steers a little way off the middle.
      const reach = RADIUS * 0.34 * smooth(travelled / 8)
      place.x += s.steerX * reach
      place.y += s.steerY * reach
      ahead.x += s.steerX * reach * 0.4
      ahead.y += s.steerY * reach * 0.4

      lens.position.copy(place)
      lens.up.set(0, 1, 0)
      lens.lookAt(ahead)
      // A slow roll, and a lean into the pointer.
      lens.rotateZ(Math.sin(s.clock * 0.23) * 0.1 * depth - s.steerX * 0.12 * depth)

      fov = MathUtils.lerp(FOV, FOV_INSIDE, smooth((travelled - 0.5) / 13)) + s.surge * 9
    } else {
      // Outside, the camera only ever backs away along one line. The pointer shifts it a little for depth.
      const drift = 1 - closing
      lens.position.set(s.steerX * 0.7 * drift, s.steerY * 0.45 * drift, gap)
      lens.up.set(0, 1, 0)
      lens.lookAt(0, 0, 0)
    }

    if (Math.abs(lens.fov - fov) > 0.01) {
      lens.fov = fov
      lens.updateProjectionMatrix()
    }

    // The wall keeps streaming past with the page still: slowly at the mouth, quicker inside.
    s.flow += step * (CRUISE * (0.3 + 0.7 * depth) + s.surge * 46)
    uniforms.uTime.value = s.clock
    uniforms.uFlow.value = s.flow
    uniforms.uDepth.value = depth
    uniforms.uSurge.value = s.surge
    uniforms.uFade.value = 1 - smooth((p - EXIT_FROM) / (EXIT_TO - EXIT_FROM))

    if (body.current) body.current.visible = !inside
    if (opening.current) opening.current.visible = !inside
    if (view.current) {
      // The sheet the inside of the tunnel is drawn on goes wherever the camera does.
      view.current.visible = inside
      view.current.position.copy(lens.position)
      view.current.quaternion.copy(lens.quaternion)
    }

    // Light pours out of the top once it starts to tip, in whatever colour the tunnel is passing.
    lightAt(s.clock * 0.03 + 0.3, glowColour)
    const pouring = inside ? 0 : tipped
    if (glow.current) {
      glowMaterial.color.copy(glowColour)
      glowMaterial.opacity = pouring * 0.55 * smooth((gap - 0.4) / 2)
      glow.current.visible = glowMaterial.opacity > 0.002
    }
    if (spill.current) {
      spill.current.color.copy(glowColour)
      spill.current.intensity = pouring * 4
    }

    // The two coloured lights behind the mark, moving on a pair with each click as they do in the hero.
    const tune = settings.get()
    const pair = moodColours[(Math.max(0, Math.round(tune.mood)) + current.presses) % moods.length]!
    const blend = 1 - Math.exp(-step * 4)
    rims.current[0]?.color.lerp(pair[0], blend)
    rims.current[1]?.color.lerp(pair[1], blend)

    // The shards ride the wall towards the camera and go back to the far end once they are past.
    const behind = travelled - SHARD_BEHIND
    for (const [shape, set] of shardSets.entries()) {
      const mesh = sets.current[shape]
      if (!mesh) continue
      mesh.visible = inside
      if (!inside) continue

      // A narrow screen is mostly a phone: half as many.
      const count = aspect < 0.8 ? Math.ceil(set.length / 2) : set.length
      mesh.count = count

      for (let index = 0; index < count; index += 1) {
        const shard = set[index]!
        const z =
          behind + MathUtils.euclideanModulo(shard.z - s.flow * shard.drift - behind, SHARD_SPAN)
        centreAt(z, middle)
        dummy.position.set(middle.x + shard.x, middle.y + shard.y, z)
        dummy.rotation.set(
          shard.turn[0] + s.clock * shard.spin[0],
          shard.turn[1] + s.clock * shard.spin[1],
          shard.turn[2],
        )
        // None near the mouth, so nothing appears from nowhere on the way in.
        const grown = smooth((z - 5) / 12)
        dummy.scale.set(shard.size[0] * grown, shard.size[1] * grown, shard.size[2] * grown)
        dummy.updateMatrix()
        mesh.setMatrixAt(index, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }

    // The music is told where things have got to a few times a second.
    if (s.clock - s.told > 0.1) {
      s.told = s.clock
      const presence = smooth((s.enter - 0.2) / 0.7) * (1 - smooth((p - 0.94) / 0.06))
      music.update(presence, tipped * 0.3 + depth * 0.7, s.rush)
    }
  })

  return (
    <>
      <ambientLight intensity={0.3} />
      <directionalLight position={[-5, 6, 9]} intensity={2.2} />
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

          {shardSets.map((set, shape) => (
            <instancedMesh
              key={shape}
              ref={(mesh) => {
                sets.current[shape] = mesh
              }}
              args={[shardGeometries[shape], shardMaterial, set.length]}
              frustumCulled={false}
              visible={false}
            />
          ))}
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
