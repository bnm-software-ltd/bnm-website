import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  ShaderMaterial,
  Vector2,
} from 'three'

import { MARK_DEPTH, MARK_HEIGHT, seeded } from '@/components/hero/geometry'
import { moods } from '@/components/hero/settings'
import { markOutline, markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

/**
 * The tunnel inside the mark. It is not a model: every pixel works out
 * where its line of sight meets the wall of a long bending tube, and what
 * colour the wall is there. That is why it can sit inside the mark and be
 * far longer than the mark is.
 *
 * The tunnel has its own space. Its mouth is the flat top of the mark's
 * stem, at the origin, and it runs away along +z.
 */

/** Half the width of the tube. */
export const RADIUS = 2.4
/** How far the camera travels down it over the whole scroll. */
export const FLIGHT = 70
/** Past this the wall is lost in the glow. */
const FAR = 90

/** The tube runs straight for this far in from the mouth, then starts to wander. */
const STRAIGHT = 5
const WANDER = 24
/** The bends: how far, how often and from where, across and then up and down. */
const BENDS = {
  across: [
    { size: 1.5, rate: 0.105, from: 0 },
    { size: 0.9, rate: 0.061, from: 1.7 },
  ],
  up: [{ size: 1.2, rate: 0.083, from: 0.6 }],
} as const

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Where the middle of the tube is at a given depth. The shader has the same sum. */
export function centreAt(z: number, out: Vector2) {
  const ease = smoothstep(STRAIGHT, STRAIGHT + WANDER, z)
  let x = 0
  let y = 0
  for (const bend of BENDS.across) x += bend.size * Math.sin(z * bend.rate + bend.from)
  for (const bend of BENDS.up) y += bend.size * Math.sin(z * bend.rate + bend.from)
  return out.set(x * ease, y * ease)
}

const num = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`)
const sum = (bends: readonly { size: number; rate: number; from: number }[]) =>
  bends
    .map((bend) => `${num(bend.size)} * sin(z * ${num(bend.rate)} + ${num(bend.from)})`)
    .join(' + ')

/**
 * The mouth: the flat top of the stem, found from the logo's own outline
 * as its highest edge, and brought in a little so the mark keeps a lip
 * round the opening.
 */
const LIP = 0.06
const unit = MARK_HEIGHT / markSize.height
const top = Math.min(...markOutline.map(([, y]) => y))
const across = markOutline.filter(([, y]) => y === top).map(([x]) => x)
const left = Math.min(...across)
const right = Math.max(...across)

export const mouth = {
  /** Its middle, in the mark's own space. */
  centre: [
    ((left + right) / 2 - markSize.width / 2) * unit,
    (markSize.height / 2 - top) * unit,
    0,
  ] as const,
  /** Across the stem, then front to back. */
  size: [(right - left) * unit - LIP * 2, MARK_DEPTH - LIP * 2] as const,
}

/**
 * The colours of the tunnel are the colours of the hero's lights, put in
 * an order that runs round the spectrum: orange, pink, violet, cyan,
 * mint, lime, yellow, red, and back to orange.
 */
const [warm, cool, green, hot] = moods
export const lights = [
  warm.colours[0],
  warm.colours[1],
  cool.colours[1],
  cool.colours[0],
  green.colours[1],
  green.colours[0],
  hot.colours[0],
  hot.colours[1],
].map((colour) => new Color(colour))

/** The colour a given way round the lights. 0 and 1 are both the first of them. */
export function lightAt(t: number, out: Color) {
  const at = (t - Math.floor(t)) * lights.length
  const index = Math.min(lights.length - 1, Math.floor(at))
  const mixing = at - index
  return out
    .copy(lights[index]!)
    .lerp(lights[(index + 1) % lights.length]!, mixing * mixing * (3 - 2 * mixing))
}

/** One set of values, read by every material that draws the tunnel. */
export const uniforms = {
  uTime: { value: 0 },
  /** How far the wall has streamed past. It keeps moving when the page is still. */
  uFlow: { value: 0 },
  /** 0 at the mouth, 1 once well inside. */
  uDepth: { value: 0 },
  /** 1 as normal, 0 faded right out to the colour of the page. */
  uFade: { value: 1 },
  /** Jumps up on a click and dies away. */
  uSurge: { value: 0 },
  uGround: { value: new Color(palette.ground) },
  /** From the scene's space into the tunnel's. */
  uToTunnel: { value: new Matrix4() },
  uMouth: { value: new Vector2(...mouth.size) },
}

const shared = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uDepth;
uniform float uFade;
uniform float uSurge;
uniform vec3 uGround;
uniform mat4 uToTunnel;

const float RADIUS = ${num(RADIUS)};
const float FAR = ${num(FAR)};
const float TAU = 6.28318530718;

vec2 centre(float z) {
  float ease = smoothstep(${num(STRAIGHT)}, ${num(STRAIGHT + WANDER)}, z);
  return ease * vec2(${sum(BENDS.across)}, ${sum(BENDS.up)});
}

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  float total = 0.0;
  float size = 0.5;
  for (int i = 0; i < 4; i++) {
    total += size * noise(p);
    p = p * 2.03 + 11.7;
    size *= 0.5;
  }
  return total;
}

const vec3 LIGHTS[${lights.length}] = vec3[${lights.length}](
  ${lights.map((light) => `vec3(${num(light.r)}, ${num(light.g)}, ${num(light.b)})`).join(',\n  ')}
);

/* Each of the lights in turn, one running into the next. */
vec3 spectrum(float t) {
  float at = fract(t) * ${num(8)};
  int index = min(int(at), ${7});
  float mixing = fract(at);
  mixing = mixing * mixing * (3.0 - 2.0 * mixing);
  return mix(LIGHTS[index], LIGHTS[(index + 1) % ${8}], mixing);
}

/* How far along a line of sight the wall is. Steps as far as it is safe to each time. */
float reach(vec3 from, vec3 towards) {
  float t = 0.0;
  // Looking in from outside, start at the mouth.
  if (from.z < 0.0 && towards.z > 0.0) t = -from.z / towards.z;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = from + towards * t;
    float room = RADIUS - length(p.xy - centre(p.z));
    if (room < 0.003 + 0.004 * t) break;
    t += room * 0.85;
    if (t > FAR) break;
  }
  return min(t, FAR);
}

vec3 wall(vec3 p) {
  vec2 q = p.xy - centre(p.z);
  float angle = atan(q.y, q.x);
  // Round the tube as a point on a circle, so the pattern has no seam.
  vec2 ring = vec2(cos(angle), sin(angle));
  float along = p.z + uFlow;

  // Slow marbling, drawn out along the tunnel and folded through itself once.
  float fold = fbm(vec3(ring * 1.5, along * 0.055 + uTime * 0.025));
  float bands = fbm(vec3(ring * 2.1 + (fold - 0.5) * 2.6, along * 0.08 + fold * 1.2));

  float hue = bands * 0.9 + along * 0.007 + uTime * 0.012;
  vec3 colour = spectrum(hue);

  // The marbling is ribbons of light with the dark of the page between them.
  float lit = smoothstep(0.38, 0.62, bands);

  // Contours run through it, like oil on water: a bright thread along
  // each one and a dark seam half way to the next.
  float level = abs(fract(bands * 9.0) - 0.5) * 2.0;
  float thread = smoothstep(0.84, 1.0, level);
  float seam = 1.0 - smoothstep(0.0, 0.5, level);

  colour *= 0.02 + 1.3 * lit;
  colour *= 1.0 - seam * 0.85;
  colour += thread * mix(spectrum(hue + 0.12), vec3(1.0), 0.35) * (0.2 + 0.8 * lit);

  // Fine bright streaks that only show at speed.
  float streak = noise(vec3(ring * 16.0, along * 0.3));
  colour += pow(smoothstep(0.62, 0.98, streak), 2.0)
    * (0.1 + 0.9 * uDepth)
    * mix(spectrum(hue + 0.2), vec3(1.0), 0.5);

  // And a thin hoop of light every so often, to count the distance by.
  float hoop = smoothstep(0.986, 1.0, abs(fract(along / 14.0) - 0.5) * 2.0);
  colour += hoop * mix(spectrum(hue + 0.5), vec3(1.0), 0.4);

  return colour;
}

/* Distance sinks everything into the dark. */
float sunk(float away) {
  return exp(-away * 0.028);
}

/* What is seen looking from a point in a direction, both in the tunnel's space. */
vec3 tunnel(vec3 from, vec3 towards) {
  float t = reach(from, towards);
  vec3 colour = wall(from + towards * t) * sunk(t);

  // Except at the very far end of a straight, where there is always a light.
  float end = smoothstep(0.55, 1.0, t / FAR);
  colour += end * end * mix(spectrum(uTime * 0.03 + 0.3), vec3(1.0), 0.55) * 1.6;

  return colour * (1.0 + uSurge * 0.9);
}

/*
 * Bright colours are rolled off instead of clipped. The darkest the tunnel
 * gets is the colour of the page, which is also what it fades out to.
 */
vec3 finish(vec3 colour) {
  colour = 1.0 - exp(-max(colour, 0.0) * 1.6);
  return mix(uGround, uGround + (1.0 - uGround) * colour, uFade);
}
`

const surfaceVertex = /* glsl */ `
varying vec3 vWorld;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const surfaceFragment = /* glsl */ `
${shared}
uniform vec2 uMouth;
varying vec3 vWorld;
varying vec2 vUv;

void main() {
  #ifdef MOUTH
    // The opening has rounded corners, like every corner of the mark.
    float corner = 0.05;
    vec2 d = abs(vUv - 0.5) * uMouth - (uMouth * 0.5 - corner);
    if (length(max(d, 0.0)) > corner) discard;
  #endif

  vec3 from = (uToTunnel * vec4(cameraPosition, 1.0)).xyz;
  vec3 towards = normalize(mat3(uToTunnel) * (vWorld - cameraPosition));
  gl_FragColor = vec4(finish(tunnel(from, towards)), 1.0);
  #include <colorspace_fragment>
}
`

const shardVertex = /* glsl */ `
varying vec3 vWorld;

void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const shardFragment = /* glsl */ `
${shared}
varying vec3 vWorld;

void main() {
  vec3 view = normalize(vWorld - cameraPosition);
  // Each face is flat, so its direction comes straight from its own slope.
  // A face too small to have one is treated as facing the camera.
  vec3 slope = cross(dFdx(vWorld), dFdy(vWorld));
  float steep = length(slope);
  vec3 normal = steep > 0.0 ? slope / steep : -view;
  if (dot(normal, view) > 0.0) normal = -normal;

  // Black lacquer: nothing of its own, and the tunnel mirrored in it,
  // faintly face on and strongly where a face is seen edge on.
  vec3 from = (uToTunnel * vec4(vWorld, 1.0)).xyz;
  vec3 towards = normalize(mat3(uToTunnel) * reflect(view, normal));
  float edgeOn = pow(clamp(1.0 - dot(-view, normal), 0.0, 1.0), 3.0);
  vec3 colour = tunnel(from, towards) * mix(0.05, 0.9, edgeOn);

  // Far ones sink into the same dark as the wall, so they arrive out of it.
  colour *= sunk(length(vWorld - cameraPosition));

  gl_FragColor = vec4(finish(colour), 1.0);
  #include <colorspace_fragment>
}
`

/**
 * A single triangle big enough to cover a rectangle of the given size.
 * The tunnel is drawn on flat sheets, and a sheet made the usual way, as
 * two triangles, can show a hairline of specks along the join when it is
 * cut off by the edge of the screen. One triangle has no join.
 */
function cover(width: number, height: number, z = 0) {
  const w = width / 2
  const h = height / 2
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-w, -h, z, 3 * w, -h, z, -w, 3 * h, z]), 3),
  )
  // 0 to 1 across the rectangle itself. The shader drops whatever falls outside that.
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2))
  return geometry
}

export const mouthGeometry = cover(mouth.size[0], mouth.size[1])
/** Held a little way in front of the camera, and wide enough to fill any screen from there. */
export const viewGeometry = cover(7, 2.8, -1)

/** The opening in the top of the mark, seen from outside. */
export const mouthMaterial = new ShaderMaterial({
  uniforms,
  vertexShader: surfaceVertex,
  fragmentShader: surfaceFragment,
  defines: { STEPS: 44, MOUTH: '' },
  side: DoubleSide,
  toneMapped: false,
  // Sits on the mark's top face. This keeps the two from flickering.
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
})

/** The whole view, once the camera is inside. */
export const insideMaterial = new ShaderMaterial({
  uniforms,
  vertexShader: surfaceVertex,
  fragmentShader: surfaceFragment,
  defines: { STEPS: 44 },
  side: DoubleSide,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
})

export const shardMaterial = new ShaderMaterial({
  uniforms,
  vertexShader: shardVertex,
  fragmentShader: shardFragment,
  // A mirror image can be rougher than the real thing.
  defines: { STEPS: 16 },
  side: DoubleSide,
  toneMapped: false,
})

const TURN = Math.PI * 2

/**
 * A splinter: a few points round a waist and a tip at each end, none of
 * them quite where a tidy shape would put them.
 */
function splinter(random: () => number) {
  const sides = 3 + Math.floor(random() * 2)
  const waist = Array.from({ length: sides }, (_, index) => {
    const angle = ((index + (random() - 0.5) * 0.5) / sides) * TURN
    const radius = 0.22 + random() * 0.3
    return [Math.cos(angle) * radius, (random() - 0.5) * 0.5, Math.sin(angle) * radius] as const
  })
  const tips = [
    [(random() - 0.5) * 0.2, 0.9 + random() * 0.7, (random() - 0.5) * 0.2],
    [(random() - 0.5) * 0.2, -0.5 - random() * 0.6, (random() - 0.5) * 0.2],
  ] as const

  const points: number[] = []
  for (let index = 0; index < sides; index += 1) {
    const a = waist[index]!
    const b = waist[(index + 1) % sides]!
    points.push(...tips[0], ...b, ...a, ...tips[1], ...a, ...b)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  return geometry
}

export type Shard = {
  /** Which of the splinter shapes it is. */
  shape: number
  /** Where it sits across the tube, and how deep it starts. */
  x: number
  y: number
  z: number
  /** How fast it is carried along with the wall. Slower ones seem further off. */
  drift: number
  size: [number, number, number]
  turn: [number, number, number]
  spin: [number, number]
}

/** The stretch of tunnel the shards are spread along. They go round again at the end of it. */
export const SHARD_SPAN = 84
/** How far behind the camera a shard carries on before it goes back to the far end. */
export const SHARD_BEHIND = 3
export const SHARD_SHAPES = 3

const shapeRandom = seeded(29)
export const shardGeometries = Array.from({ length: SHARD_SHAPES }, () => splinter(shapeRandom))

export const shards: Shard[] = (() => {
  const random = seeded(41)

  return Array.from({ length: 150 }, (_, index) => {
    const angle = random() * TURN
    // Most keep to the outside. A few come near enough the middle to brush past.
    const out = RADIUS * (0.4 + 0.46 * Math.sqrt(random()))
    const size = 0.24 + random() * random() * 0.75
    // Every third one is beaten flat into a blade.
    const flat = index % 3 === 0 ? 0.45 : 1

    return {
      shape: index % SHARD_SHAPES,
      x: Math.cos(angle) * out,
      y: Math.sin(angle) * out,
      z: random() * SHARD_SPAN,
      drift: 0.55 + random() * 0.9,
      size: [size * flat, size * (0.8 + random() * 1.1), size],
      turn: [random() * TURN, random() * TURN, random() * TURN],
      spin: [(random() - 0.5) * 1.6, (random() - 0.5) * 1.6],
    }
  })
})()
