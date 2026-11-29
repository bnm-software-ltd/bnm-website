import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  ShaderMaterial,
  Vector2,
} from 'three'

import { MARK_DEPTH, MARK_HEIGHT } from '@/components/hero/geometry'
import { moods } from '@/components/hero/settings'
import { markCounter, markOutline, markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

/**
 * The tunnel inside the mark. It is not a model: every pixel works out
 * where its line of sight meets the wall of a long bending tube, and what
 * the wall looks like there. That is why it can sit inside the mark and
 * be far longer than the mark is.
 *
 * The tunnel has its own space. Its mouth is the flat top of the mark's
 * stem, at the origin, and it runs away along +z. It has three stretches,
 * each running into the next: marbled colour, a lattice of lines of
 * light, and a calm hall. At the far end it comes out through the opening
 * in the bowl of a second mark.
 */

/** Half the width of the tube. */
export const RADIUS = 2.4
/** Half the width of the hall in the calm stretch, which is also less tall than it is wide. */
const HALL = 3.2
const HALL_SQUASH = 1.23
/** How far apart the hall's windows are. */
const BAY = 9

/** Where the lattice takes over from the marbling, and the hall from the lattice. */
export const TO_LATTICE = 75
export const TO_HALL = 150
/** How long each takes to give way to the next. */
const BLEND = 9
/** The far end: the plane of the opening the camera leaves by. */
export const END = 232
/** Past this the wall is lost in the dark. */
const FAR = 90

/** The tube runs straight for this far in from the mouth, then starts to wander. */
const STRAIGHT = 5
const WANDER = 24
/** And it straightens again before the far end, so the way out is square on. */
const SETTLE_FROM = END - 34
const SETTLE_TO = END - 8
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

/** How far into the calm hall a given depth is, 0 to 1. */
export const hallAt = (z: number) => smoothstep(TO_HALL - BLEND, TO_HALL + BLEND, z)

/** And into the lattice. It is 0 again once the hall has taken over. */
export const latticeAt = (z: number) =>
  smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z) * (1 - hallAt(z))

/** Half the width of the way through at a given depth. */
export const widthAt = (z: number) => RADIUS + (HALL - RADIUS) * hallAt(z)

/** Where the middle of the tube is at a given depth. The shader has the same sum. */
export function centreAt(z: number, out: Vector2) {
  const ease =
    smoothstep(STRAIGHT, STRAIGHT + WANDER, z) *
    (1 - smoothstep(SETTLE_FROM, SETTLE_TO, z)) *
    (1 - 0.5 * hallAt(z))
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

const unit = MARK_HEIGHT / markSize.height
/** Logo units (y down, origin top left) to the mark's own space (y up, centred). */
const place = ([x, y]: readonly [number, number]) =>
  [(x - markSize.width / 2) * unit, (markSize.height / 2 - y) * unit] as const

/**
 * The mouth: the flat top of the stem, found from the logo's own outline
 * as its highest edge, and brought in a little so the mark keeps a lip
 * round the opening.
 */
const LIP = 0.06
const top = Math.min(...markOutline.map(([, y]) => y))
const across = markOutline.filter(([, y]) => y === top).map(([x]) => x)
const left = Math.min(...across)
const right = Math.max(...across)

export const mouth = {
  /** Its middle, in the mark's own space. */
  centre: [...place([(left + right) / 2, top]), 0] as const,
  /** Across the stem, then front to back. */
  size: [(right - left) * unit - LIP * 2, MARK_DEPTH - LIP * 2] as const,
}

/**
 * The way out: the opening in the bowl. Its outline in the mark's own
 * space, and its middle, leaving out the tail that runs down to the
 * bottom edge.
 */
const bottom = Math.max(...markOutline.map(([, y]) => y))
const opening = markCounter.filter(([, y]) => y < bottom)
const middle = place([
  (Math.min(...opening.map(([x]) => x)) + Math.max(...opening.map(([x]) => x))) / 2,
  (Math.min(...opening.map(([, y]) => y)) + Math.max(...opening.map(([, y]) => y))) / 2,
])

export const hole = {
  centre: middle,
  outline: markCounter.map(place),
  /** How far in from the back of the mark the tunnel's last plane sits. */
  inset: 0.06,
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

/** The hall is lit in one quiet colour from the cool end of them, which drifts a little. */
export const HALL_LIGHT = 0.34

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
  /** 1 once the camera has left by the far end and is looking back in. */
  uOutside: { value: 0 },
  uGround: { value: new Color(palette.ground) },
  /** From the scene's space into the tunnel's. */
  uToTunnel: { value: new Matrix4() },
  uMouth: { value: new Vector2(...mouth.size) },
}

const vec3 = (colour: Color) => `vec3(${num(colour.r)}, ${num(colour.g)}, ${num(colour.b)})`
const fore = new Color(palette.fore)

const shared = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uDepth;
uniform float uFade;
uniform float uSurge;
uniform float uOutside;
uniform vec3 uGround;
uniform mat4 uToTunnel;

const float RADIUS = ${num(RADIUS)};
const float HALL = ${num(HALL)};
const float HALL_SQUASH = ${num(HALL_SQUASH)};
const float BAY = ${num(BAY)};
const float TO_LATTICE = ${num(TO_LATTICE)};
const float TO_HALL = ${num(TO_HALL)};
const float BLEND = ${num(BLEND)};
const float END = ${num(END)};
// How far past the last plane the front of the far mark is.
const float NECK = ${num(MARK_DEPTH - hole.inset)};
const float FAR = ${num(FAR)};
const float TAU = 6.28318530718;
const vec3 FORE = ${vec3(fore)};

float hallAt(float z) {
  return smoothstep(TO_HALL - BLEND, TO_HALL + BLEND, z);
}

float latticeAt(float z) {
  return smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z) * (1.0 - hallAt(z));
}

vec2 centre(float z) {
  float ease = smoothstep(${num(STRAIGHT)}, ${num(STRAIGHT + WANDER)}, z)
    * (1.0 - smoothstep(${num(SETTLE_FROM)}, ${num(SETTLE_TO)}, z))
    * (1.0 - 0.5 * hallAt(z));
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
  ${lights.map(vec3).join(',\n  ')}
);

/* Each of the lights in turn, one running into the next. */
vec3 spectrum(float t) {
  float at = fract(t) * ${num(lights.length)};
  int index = min(int(at), ${lights.length - 1});
  float mixing = fract(at);
  mixing = mixing * mixing * (3.0 - 2.0 * mixing);
  return mix(LIGHTS[index], LIGHTS[(index + 1) % ${lights.length}], mixing);
}

const vec2 HOLE[${hole.outline.length}] = vec2[${hole.outline.length}](
  ${hole.outline.map(([x, y]) => `vec2(${num(x)}, ${num(y)})`).join(',\n  ')}
);

/*
 * Whether a point on the tunnel's last plane is inside the opening in the
 * far mark. That mark faces down the tunnel's own direction and is turned
 * half round, so its own left and right are the tunnel's right and left.
 */
bool inHole(vec2 at) {
  vec2 p = vec2(${num(hole.centre[0])}, ${num(hole.centre[1])}) - at;
  bool within = false;
  for (int i = 0; i < ${hole.outline.length}; i++) {
    vec2 a = HOLE[i];
    vec2 b = HOLE[(i + ${hole.outline.length - 1}) % ${hole.outline.length}];
    if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
      within = !within;
    }
  }
  return within;
}

/*
 * How much room there is round a point: the distance to the nearest wall,
 * or a little under. The way through is round, and squares off into a
 * hall with a floor in the calm stretch.
 */
float room(vec3 p) {
  float calm = hallAt(p.z);
  vec2 q = abs(p.xy - centre(p.z)) * vec2(1.0, mix(1.0, HALL_SQUASH, calm));
  float power = mix(2.0, 8.0, calm);
  return mix(RADIUS, HALL, calm) - pow(pow(q.x, power) + pow(q.y, power), 1.0 / power);
}

/* How far along a line of sight the wall is. Steps as far as it is safe to each time. */
float reach(vec3 from, vec3 towards) {
  float t = 0.0;
  // Looking in from outside, start at the mouth.
  if (from.z < 0.0 && towards.z > 0.0) t = -from.z / towards.z;
  for (int i = 0; i < STEPS; i++) {
    float space = room(from + towards * t);
    if (space < 0.003 + 0.004 * t) break;
    t += space * 0.75;
    if (t > FAR) break;
  }
  return min(t, FAR);
}

/* The first stretch: marbled colour. */
vec3 marble(vec2 ring, float along) {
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

/*
 * The second stretch: a dark tube drawn in lines of light, long ones
 * down its length and hoops round it. Pulses of colour run down the long
 * lines, and a few of the panels between them are lit.
 *
 * The widths are how much each measure changes from one pixel to the
 * next, which keeps a far line as fine as a near one.
 */
vec3 lattice(float angle, float along, float roundWidth, float alongWidth) {
  const float LINES = 28.0;
  const float HOOPS = 2.2;
  float a = angle / TAU * LINES + along * 0.03;
  float b = along / HOOPS;
  float aWidth = clamp(roundWidth / TAU * LINES, 0.0, 0.5);
  float bWidth = clamp(alongWidth / HOOPS, 0.0, 0.5);

  // How far each is from its nearest line, 0 to 0.5.
  float fromA = 0.5 - abs(fract(a) - 0.5);
  float fromB = 0.5 - abs(fract(b) - 0.5);
  float lineA = 1.0 - smoothstep(0.025, 0.025 + aWidth * 1.5, fromA);
  float lineB = 1.0 - smoothstep(0.008, 0.008 + bWidth * 1.5, fromB);
  // Very far off the lines crowd together. They are let go dim, not left to shimmer.
  lineA *= 1.0 - smoothstep(0.2, 0.5, aWidth);
  lineB *= 1.0 - smoothstep(0.2, 0.5, bWidth);

  float line = floor(a + 0.5);
  float own = hash(vec3(line, 1.3, 2.7));
  float run = fract(along * 0.035 - uTime * (0.25 + 0.5 * own) + own * 7.0);
  float pulse = pow(run, 14.0);

  vec3 colour = vec3(0.004);
  colour += FORE * (lineA * 0.3 + lineB * 0.22);
  colour += lineA * pulse * mix(spectrum(own * 3.0 + along * 0.004), vec3(1.0), 0.3) * 2.4;
  colour += exp(-fromA * 16.0) * pulse * spectrum(own * 3.0 + along * 0.004) * 0.5;

  // One panel in a dozen is lit, and breathes.
  float panel = hash(vec3(floor(a), floor(b), 7.0));
  float lit = step(0.92, panel) * (0.55 + 0.45 * sin(uTime * (1.2 + panel * 3.0) + panel * 40.0));
  float inset = smoothstep(0.06, 0.12, fromA) * smoothstep(0.06, 0.12, fromB);
  colour += lit * inset * spectrum(panel * 5.0 + along * 0.004) * 0.6;

  return colour;
}

/* A tall window with a round top, as a distance: under 0 inside it. */
float arch(vec2 at) {
  const float HALF = 1.3;
  const float SIDES = 2.0;
  vec2 d = vec2(abs(at.x), at.y);
  float body = max(d.x - HALF, max(-d.y, d.y - SIDES));
  float cap = length(vec2(d.x, d.y - SIDES)) - HALF;
  return min(body, cap);
}

/*
 * The third stretch: a calm hall. Plain dark walls in one quiet colour,
 * a tall window of light every few paces down each side, the light from
 * them lying across the floor, and a single thin line of light along the
 * ceiling.
 */
vec3 hall(vec2 q, float along) {
  vec3 tint = spectrum(${num(HALL_LIGHT)} + 0.05 * sin(uTime * 0.07));
  vec3 light = mix(FORE, tint, 0.22) * 1.25;
  // The tunnel's own up is the scene's down.
  float up = -q.y;
  vec2 a = abs(q) * vec2(1.0, HALL_SQUASH);
  float across = (fract(along / BAY) - 0.5) * BAY;

  if (a.x > a.y) {
    float window = arch(vec2(across, up + 1.9));
    float glass = 1.0 - smoothstep(-0.05, 0.05, window);
    float spill = exp(-max(window, 0.0) * 1.1);
    return tint * (0.045 + 0.2 * spill) + light * glass;
  }

  if (up < 0.0) {
    float fromWall = HALL - abs(q.x);
    float bar = 1.0 - smoothstep(0.9, 2.4, abs(across));
    return tint * 0.03 + light * exp(-fromWall * 0.42) * (0.3 + 0.7 * bar) * 0.5;
  }

  float strip = 1.0 - smoothstep(0.05, 0.11, abs(q.x));
  return tint * 0.03 + light * (strip * 0.9 + exp(-abs(q.x) * 1.6) * 0.08);
}

/* What the wall looks like at a point on it. */
vec3 wall(vec3 p) {
  vec2 q = p.xy - centre(p.z);
  float angle = atan(q.y, q.x);
  // Round the tube as a point on a circle, so nothing has a seam.
  vec2 ring = vec2(cos(angle), sin(angle));
  float along = p.z + uFlow;
  float roundWidth = length(fwidth(ring));
  float alongWidth = fwidth(along);

  float calm = hallAt(p.z);
  float lined = latticeAt(p.z);
  float marbled = 1.0 - smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, p.z);

  vec3 colour = vec3(0.0);
  if (marbled > 0.001) colour += marbled * marble(ring, along);
  if (lined > 0.001) colour += lined * lattice(angle, along, roundWidth, alongWidth);
  if (calm > 0.001) colour += calm * hall(q, along);
  return colour;
}

/* Distance sinks everything into the dark, a little less so past the first stretch. */
float sunk(float away, float z) {
  float clear = smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z);
  return exp(-away * mix(0.028, 0.019, clear));
}

/* What is seen looking from a point in a direction, both in the tunnel's space. */
vec3 tunnel(vec3 from, vec3 towards) {
  float t = reach(from, towards);
  vec3 p = from + towards * t;
  vec3 colour = wall(p) * sunk(t, p.z);

  // Except at the very far end of a straight, where there is always a light.
  float end = smoothstep(0.55, 1.0, t / FAR);
  colour += end * end * mix(spectrum(uTime * 0.03 + 0.3), vec3(1.0), 0.55) * 1.6;

  return colour * (1.0 + uSurge * 0.9);
}

/* Bright colours are rolled off instead of clipped, and the darkest anything gets is the colour of the page. */
vec3 rolled(vec3 colour) {
  colour = 1.0 - exp(-max(colour, 0.0) * 1.6);
  return uGround + (1.0 - uGround) * colour;
}

/* The tunnel also fades out to the page. */
vec3 finish(vec3 colour) {
  return mix(uGround, rolled(colour), uFade);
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

  #ifdef WAY_OUT
    if (!inHole((uToTunnel * vec4(vWorld, 1.0)).xy)) discard;
  #endif

  vec3 from = (uToTunnel * vec4(cameraPosition, 1.0)).xyz;
  vec3 towards = normalize(mat3(uToTunnel) * (vWorld - cameraPosition));
  gl_FragColor = vec4(finish(tunnel(from, towards)), 1.0);
  #include <colorspace_fragment>
}
`

const pieceVertex = /* glsl */ `
attribute vec3 aLook;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLook;

void main() {
  mat4 placed = modelMatrix * instanceMatrix;
  vec4 world = placed * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(placed) * normal;
  vLook = aLook;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const pieceFragment = /* glsl */ `
${shared}
varying vec3 vWorld;
varying vec3 vNormal;
// How strongly it mirrors, how far its polish has been rubbed back, and how pale it is underneath.
varying vec3 vLook;

void main() {
  vec3 from = (uToTunnel * vec4(vWorld, 1.0)).xyz;

  // From outside, a piece still in the tunnel is only seen through the
  // opening, and one on its way through the opening is cut to the shape
  // of it, as the mark round it would hide the rest.
  if (uOutside > 0.5) {
    if (from.z < END) {
      vec3 eye = (uToTunnel * vec4(cameraPosition, 1.0)).xyz;
      vec3 sight = from - eye;
      if (!inHole((eye + sight * ((END - eye.z) / sight.z)).xy)) discard;
    } else if (from.z < END + NECK && !inHole(from.xy)) {
      discard;
    }
  }

  vec3 view = normalize(vWorld - cameraPosition);
  vec3 normal = normalize(vNormal);
  if (dot(normal, view) > 0.0) normal = -normal;

  // What the face mirrors, and what it simply faces. A polished piece is
  // nearly all the first, most strongly where it is seen edge on. One that
  // has been rubbed back shows more of the second, and a pale one is lit by it.
  vec3 mirrored = tunnel(from, normalize(mat3(uToTunnel) * reflect(view, normal)));
  vec3 faced = tunnel(from, normalize(mat3(uToTunnel) * normal));
  float edgeOn = pow(clamp(1.0 - dot(-view, normal), 0.0, 1.0), 3.0);

  vec3 colour = mix(mirrored, faced, vLook.y * 0.6) * vLook.x * mix(0.07, 0.95, edgeOn);
  colour += faced * vLook.z * 0.55;

  // Far ones sink into the same dark as the wall.
  colour *= sunk(length(vWorld - cameraPosition), from.z);
  vec3 shown = finish(colour);

  // Out in the open it is black lacquer in a dark room. What shows on it
  // is what it mirrors: the hall's light on whatever faces back at the
  // opening, for as long as that light lasts, one soft white lamp over
  // the camera's shoulder, and a sheen along any face seen edge on.
  float open = smoothstep(END + 0.1, END + 1.6, from.z);
  if (open > 0.0) {
    vec3 facing = normalize(mat3(uToTunnel) * normal);
    vec3 glancing = normalize(mat3(uToTunnel) * reflect(view, normal));
    vec3 toOpening = normalize(vec3(0.0, 0.0, END + 0.4) - from);
    // The tunnel's own up is the scene's down, and the camera is further along it.
    vec3 toLamp = normalize(vec3(-0.35, -0.55, 0.75));

    float glow = 0.3 * max(dot(facing, toOpening), 0.0) + pow(max(dot(glancing, toOpening), 0.0), 5.0);
    float lamp = smoothstep(0.72, 0.97, dot(glancing, toLamp));

    vec3 outdoors = spectrum(${num(HALL_LIGHT)}) * glow * 0.9 * uFade;
    outdoors += FORE * (lamp * 0.55 + edgeOn * 0.2);
    outdoors *= vLook.x;
    // A pale piece is also simply lit by the lamp.
    outdoors += FORE * vLook.z * (0.05 + 0.5 * max(dot(facing, toLamp), 0.0));
    shown = mix(shown, rolled(outdoors), open);
  }

  gl_FragColor = vec4(shown, 1.0);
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
/** Laid across the far end. The shader cuts it to the shape of the opening. */
export const wayOutGeometry = cover(MARK_HEIGHT * 1.2, MARK_HEIGHT * 1.2)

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

/** The tunnel as seen back through the opening in the far mark, once the camera is out. */
export const wayOutMaterial = new ShaderMaterial({
  uniforms,
  vertexShader: surfaceVertex,
  fragmentShader: surfaceFragment,
  defines: { STEPS: 44, WAY_OUT: '' },
  side: DoubleSide,
  toneMapped: false,
})

/** The pieces that float through it. */
export const pieceMaterial = new ShaderMaterial({
  uniforms,
  vertexShader: pieceVertex,
  fragmentShader: pieceFragment,
  // A mirror image can be rougher than the real thing.
  defines: { STEPS: 16 },
  toneMapped: false,
})
