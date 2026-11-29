import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  ShaderMaterial,
  Vector2,
  type Texture,
} from 'three'

import { MARK_DEPTH, MARK_HEIGHT, SHEET } from '@/components/hero/geometry'
import { moods } from '@/components/hero/settings'
import { markCounter, markLean, markOutline, markSize } from '@/lib/mark'
import { palette } from '@/lib/palette'

/**
 * The tunnel inside the mark. It is not a model: every pixel works out
 * where its line of sight meets the wall of a long bending tube, and what
 * the wall looks like there. That is why it can sit inside the mark and
 * be far longer than the mark is.
 *
 * The tunnel has its own space. Its mouth is the flat top of the mark's
 * stem, at the origin, and it runs away along +z. It has four stretches,
 * each running into the next: marbled colour, a lattice of lines of
 * light, a dark hall with a level floor, and a bright, still corridor in
 * one soft colour. At the far end it comes out through the opening in
 * the bowl of a second mark.
 */

/** Half the width of the tube. */
export const RADIUS = 2.4
/** Half the width of the dark hall, which is also less tall than it is wide. */
const HALL = 3.2
const HALL_SQUASH = 1.23
/** How far below the middle line the level floor is, in the hall and on from there. */
const FLOOR = 2.2
/** The walls curve in to meet the floor. This is how far out from the middle their foot is. */
const WALL_FOOT = HALL * (1 - ((FLOOR * HALL_SQUASH) / HALL) ** 8) ** (1 / 8)
/**
 * The hall is lit through tall slots in its walls. Each wall has one
 * every BAY, and the two walls take turns, so there is a slot on one
 * side or the other every half of that.
 */
const BAY = 7
const SLOT = {
  width: 0.62,
  /** How far back into the wall its lit back is. */
  depth: 0.75,
  /** How far above the middle line it stops. It starts at the floor. */
  top: 1.45,
}
/** Up to this height the walls are fluted. A fine line of light runs along the join. */
const DATUM = 1.8
const FLUTE = 0.3

/**
 * The last stretch is a still, bright corridor. It is wider and taller
 * than the hall and softer at the corners, it is all one colour, and its
 * light comes in through leaning doorways, one in each wall every BAY,
 * the two walls taking turns.
 */
const SERENE = {
  half: 3.7,
  squash: 1.12,
  power: 4.5,
  bay: 8,
  door: { width: 1.5, height: 3.5, round: 0.16 },
  /** Where along the lights its colour is taken from, and how far it drifts either way. */
  tint: 0.42,
  drift: 0.07,
}
const SERENE_FOOT =
  SERENE.half * (1 - ((FLOOR * SERENE.squash) / SERENE.half) ** SERENE.power) ** (1 / SERENE.power)

/** Where the lattice takes over from the marbling, the hall from the lattice, and the still corridor from the hall. */
export const TO_LATTICE = 75
export const TO_HALL = 150
export const TO_SERENE = 215
/** How long each takes to give way to the next. */
const BLEND = 9
/** The far end: the plane of the opening the camera leaves by. */
export const END = 300
/** Past this the wall is lost in the dark. */
const FAR = 90

/** The tube runs straight for this far in from the mouth, then starts to wander. */
const STRAIGHT = 5
const WANDER = 24
/** And it straightens again before the far end, so the way out is square on. */
const SETTLE_FROM = END - 34
const SETTLE_TO = END - 8
/** How much of its bending from side to side the tube loses in the hall. */
const HALL_STRAIGHTER = 0.7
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

/**
 * How far past the lattice a given depth is, 0 to 1. From there on the
 * way through is squared off, with a floor, and level.
 */
export const hallAt = (z: number) => smoothstep(TO_HALL - BLEND, TO_HALL + BLEND, z)

/** And how far into the still corridor. */
export const sereneAt = (z: number) => smoothstep(TO_SERENE - BLEND, TO_SERENE + BLEND, z)

/** And into the lattice. It is 0 again once the hall has taken over. */
export const latticeAt = (z: number) =>
  smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z) * (1 - hallAt(z))

/** Half the width of the way through at a given depth. */
export const widthAt = (z: number) =>
  RADIUS + (HALL - RADIUS) * hallAt(z) + (SERENE.half - HALL) * sereneAt(z)

/** Where the middle of the tube is at a given depth. The shader has the same sum. */
export function centreAt(z: number, out: Vector2) {
  const ease =
    smoothstep(STRAIGHT, STRAIGHT + WANDER, z) * (1 - smoothstep(SETTLE_FROM, SETTLE_TO, z))
  // The hall has a level floor, so it only bends from side to side, and gently.
  const calm = hallAt(z)
  let x = 0
  let y = 0
  for (const bend of BENDS.across) x += bend.size * Math.sin(z * bend.rate + bend.from)
  for (const bend of BENDS.up) y += bend.size * Math.sin(z * bend.rate + bend.from)
  return out.set(x * ease * (1 - HALL_STRAIGHTER * calm), y * ease * (1 - calm))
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

/** The hall's light leans towards one quiet colour from the cool end of them, which drifts a little. */
const HALL_LIGHT = 0.34
/** How far it leans. The rest is the off-white of the page. */
const HALL_LEAN = 0.2

/** The light of the last stretch, for anything outside the tunnel that it falls on. */
export const endLight = lightAt(SERENE.tint, new Color()).lerp(new Color(palette.fore), 0.45)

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
  /** 1 while a piece of work is being shown, when the wall is turned down to let it be seen. */
  uHush: { value: 0 },
  /** How much of the view one pixel takes up, as an angle. It sets how fine a line can be drawn far off. */
  uPixel: { value: 0.001 },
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
uniform float uHush;
uniform float uPixel;
uniform vec3 uGround;
uniform mat4 uToTunnel;

const float RADIUS = ${num(RADIUS)};
const float HALL = ${num(HALL)};
const float HALL_SQUASH = ${num(HALL_SQUASH)};
const float FLOOR = ${num(FLOOR)};
const float WALL_FOOT = ${num(WALL_FOOT)};
const float BAY = ${num(BAY)};
const float SLOT_WIDTH = ${num(SLOT.width)};
const float SLOT_DEPTH = ${num(SLOT.depth)};
const float SLOT_TOP = ${num(SLOT.top)};
const float DATUM = ${num(DATUM)};
const float FLUTE = ${num(FLUTE)};
const float SERENE_HALF = ${num(SERENE.half)};
const float SERENE_SQUASH = ${num(SERENE.squash)};
const float SERENE_POWER = ${num(SERENE.power)};
const float SERENE_FOOT = ${num(SERENE_FOOT)};
const float SERENE_BAY = ${num(SERENE.bay)};
const float DOOR_WIDTH = ${num(SERENE.door.width)};
const float DOOR_HEIGHT = ${num(SERENE.door.height)};
const float DOOR_ROUND = ${num(SERENE.door.round)};
// How far the logo's uprights lean for each unit they rise.
const float LEAN = ${num(markLean)};
const float TO_LATTICE = ${num(TO_LATTICE)};
const float TO_HALL = ${num(TO_HALL)};
const float TO_SERENE = ${num(TO_SERENE)};
const float BLEND = ${num(BLEND)};
const float END = ${num(END)};
const float FAR = ${num(FAR)};
const float TAU = 6.28318530718;
const vec3 FORE = ${vec3(fore)};

float hallAt(float z) {
  return smoothstep(TO_HALL - BLEND, TO_HALL + BLEND, z);
}

float sereneAt(float z) {
  return smoothstep(TO_SERENE - BLEND, TO_SERENE + BLEND, z);
}

float latticeAt(float z) {
  return smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z) * (1.0 - hallAt(z));
}

vec2 centre(float z) {
  float ease = smoothstep(${num(STRAIGHT)}, ${num(STRAIGHT + WANDER)}, z)
    * (1.0 - smoothstep(${num(SETTLE_FROM)}, ${num(SETTLE_TO)}, z));
  float calm = hallAt(z);
  return ease
    * vec2(1.0 - ${num(HALL_STRAIGHTER)} * calm, 1.0 - calm)
    * vec2(${sum(BENDS.across)}, ${sum(BENDS.up)});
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
 * or a little under. The way through is round, squares off into the
 * hall, and opens out and softens again for the still corridor.
 */
float shell(vec2 q, float calm, float still) {
  float squash = mix(mix(1.0, HALL_SQUASH, calm), SERENE_SQUASH, still);
  float power = mix(mix(2.0, 8.0, calm), SERENE_POWER, still);
  float width = mix(mix(RADIUS, HALL, calm), SERENE_HALF, still);
  vec2 a = abs(q) * vec2(1.0, squash);
  return width - pow(pow(a.x, power) + pow(a.y, power), 1.0 / power);
}

/*
 * How far below a point the hall's floor is. The floor is level, and
 * comes up into the tube as the tube squares off. The tunnel's own up is
 * the scene's down, so the floor is on the +y side.
 */
float drop(vec2 q, float calm) {
  return mix(RADIUS * 1.6, FLOOR, calm) - q.y;
}

/*
 * How far along a line of sight the wall is. Steps as far as it is safe
 * to each time, and no more than so many times.
 *
 * The loop is written to run its full count and do nothing once it has
 * finished, never to stop early, whether by a break or by its own
 * condition. Chrome's software renderer shades four pixels at once, and
 * when one of the four left this loop before the others it lost that
 * pixel altogether, which showed as dark flecks along the edges of the
 * pieces.
 */
float reach(vec3 from, vec3 towards, int most) {
  float t = 0.0;
  // Looking in from outside, start at the mouth.
  if (from.z < 0.0 && towards.z > 0.0) t = -from.z / towards.z;

  float last = t;
  float gap = 0.0;
  float lastGap = 0.0;
  bool met = false;
  bool done = false;
  for (int i = 0; i < STEPS; i++) {
    if (!done && i < most) {
      vec3 p = from + towards * t;
      float calm = hallAt(p.z);
      vec2 q = p.xy - centre(p.z);
      float space = shell(q, calm, sereneAt(p.z));
      float below = drop(q, calm);
      gap = min(space, below);
      if (gap < 0.003 + 0.004 * t) {
        met = true;
        done = true;
      } else {
        // The floor is flat, so a line of sight heading down to it can go
        // nearly all the way in one step. While the floor is still coming
        // up to meet it, it goes more carefully. One heading up never gets there.
        float sinking = max(towards.y, 0.0) + 0.3 * (1.0 - step(0.999, calm));
        float toFloor = sinking > 0.0001 ? 0.98 * below / sinking : FAR;
        last = t;
        lastGap = gap;
        t += min(space * 0.75, toFloor);
        if (t > FAR) done = true;
      }
    }
  }

  // It stops a little short of the wall. If the wall was coming up
  // steadily over the last step, how much further it is can be judged
  // from that, which keeps whatever is drawn on the wall in its place.
  if (met && lastGap > gap + 0.0005) {
    t += clamp(gap * (t - last) / (lastGap - gap), -1.0, 2.0);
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

/* The light the hall is lit by: the off-white of the page, leaning a little towards one quiet colour that drifts. */
vec3 hallLight() {
  return mix(FORE, spectrum(${num(HALL_LIGHT)} + 0.05 * sin(uTime * 0.07)), ${num(HALL_LEAN)}) * 1.15;
}

/*
 * How far along the hall a point is from the middle of the nearest slot
 * in one wall. The right-hand wall's are half a bay on from the left's.
 */
float fromSlot(float along, float side) {
  return (fract((along + (side > 0.0 ? 0.5 * BAY : 0.0)) / BAY) - 0.5) * BAY;
}

/*
 * How much of a slot's light reaches a point so far to one side of it
 * and so far out in front. Straight out it all does. It spreads with
 * distance, and thins as it spreads.
 */
float fan(float aside, float before) {
  return clamp(1.0 - (abs(aside) - 0.5 * SLOT_WIDTH) / (0.4 * before + 0.1), 0.0, 1.0);
}

/*
 * How bright it is in through a slot. A slot is a recess with a lit
 * back, and it is worked out, not modelled: the line of sight is carried
 * on from the opening to whichever face of the recess it meets first.
 * 'at' is where it crosses the opening, as how far along from the slot's
 * middle and how high. 'going' is its direction: outwards, along, and up.
 */
float recess(vec2 at, vec3 going) {
  float toBack = SLOT_DEPTH / going.x;
  float toFlank = abs(going.y) < 0.0001
    ? 10000.0
    : ((going.y > 0.0 ? 0.5 : -0.5) * SLOT_WIDTH - at.x) / going.y;
  float toEnd = abs(going.z) < 0.0001
    ? 10000.0
    : ((going.z > 0.0 ? SLOT_TOP : -FLOOR) - at.y) / going.z;
  float t = min(toBack, min(toFlank, toEnd));
  // The sides, the top and the foot are lit by the back, most strongly where they meet it.
  float deep = clamp(going.x * t / SLOT_DEPTH, 0.0, 1.0);

  if (toBack <= t) {
    vec2 on = at + going.yz * t;
    float height = (on.y + FLOOR) / (SLOT_TOP + FLOOR);
    float across = 2.0 * on.x / SLOT_WIDTH;
    return (1.0 - 0.2 * across * across) * (1.3 - 0.3 * height);
  }
  if (toFlank <= t) return 0.28 + 0.6 * deep;
  return going.z > 0.0 ? 0.15 + 0.5 * deep : 0.3 + 0.6 * deep;
}

/*
 * The third stretch: a calm hall, like a gallery at night. Its walls are
 * dark and fluted, with a tall slot of light let into one side and then
 * the other. Each slot throws a blade of light across a polished floor
 * and on to the wall facing it. A fine line of light runs down the middle
 * of the ceiling, and another along each wall above the slots.
 *
 * 'away' is how far the eye is from the point, which sets how fine
 * anything can be drawn there. 'gloss' comes back as how much of a
 * mirror the surface is: the floor is, and nothing else.
 */
vec3 hall(vec3 p, vec2 q, vec3 towards, float away, float calm, out float gloss) {
  vec3 light = hallLight();
  float along = p.z + uFlow;
  // The tunnel's own up is the scene's down.
  float up = -q.y;
  // How far apart two neighbouring pixels are, out where this is.
  float grain = away * uPixel;
  #ifndef POLISH
    // What a piece mirrors is kept soft. A fine line would only sparkle along its edges.
    grain = max(grain, 0.3);
  #endif
  float left = fromSlot(along, -1.0);
  float right = fromSlot(along, 1.0);
  gloss = 0.0;

  if (q.y > mix(RADIUS * 1.6, FLOOR, calm) - 0.03 - 0.006 * away) {
    // The floor: dark stone, with the light from each slot lying across it.
    float fromLeft = max(WALL_FOOT + q.x, 0.0);
    float fromRight = max(WALL_FOOT - q.x, 0.0);
    float pool = pow(fan(left, fromLeft), 1.5) / (1.0 + 0.7 * fromLeft)
      + pow(fan(right, fromRight), 1.5) / (1.0 + 0.7 * fromRight);
    // Polished: it mirrors a little looking straight down and nearly everything looking along it.
    gloss = 0.1 + 0.85 * pow(1.0 - clamp(towards.y, 0.0, 1.0), 3.0);
    return light * (0.002 + 0.05 * pool);
  }

  float side = q.x > 0.0 ? 1.0 : -1.0;
  float own = side > 0.0 ? right : left;
  float other = side > 0.0 ? left : right;
  // Seen at a slant, a pixel covers a longer run of wall.
  float wide = grain / max(abs(towards.x), 0.05);

  // The wall is lit from across the hall, by the slot facing it in the other one.
  float lit = exp(-other * other / 2.6) * (1.0 - smoothstep(SLOT_TOP - 0.6, SLOT_TOP + 1.0, up));
  float shade = 0.0022 + 0.03 * lit;

  // The flutes catch that light on the side of each that faces it. Far off they are too fine to draw.
  float lower = 1.0 - smoothstep(-grain, grain, up - DATUM);
  float fine = lower * (1.0 - smoothstep(0.2, 0.55, wide / FLUTE));
  float turn = along / FLUTE * TAU;
  float slant = -other / length(vec2(other, 2.0 * HALL));
  shade *= 1.0 + fine * (0.8 * sin(turn) * slant - 0.2 * (0.5 - 0.5 * cos(turn)));
  vec3 colour = light * shade;

  // The line along the join.
  float rule = 1.0 - smoothstep(0.008, 0.008 + 1.5 * grain, abs(up - DATUM));
  colour += light * 0.045 * rule * (1.0 - smoothstep(0.02, 0.09, grain));

  // The slots open as the hall does, and close again where it gives way.
  float opened = smoothstep(0.7, 1.0, calm) * (1.0 - smoothstep(0.0, 0.6, sereneAt(p.z)));
  // A little of each slot's light bleeds on to the wall round it.
  float beside = length(max(vec2(abs(own) - 0.5 * SLOT_WIDTH, up - SLOT_TOP), 0.0));
  colour += light * 0.03 * exp(-beside * 2.2) * opened;

  float open = (1.0 - smoothstep(-wide, wide, abs(own) - 0.5 * SLOT_WIDTH))
    * (1.0 - smoothstep(-grain, grain, up - SLOT_TOP))
    * opened;
  if (open > 0.001) {
    vec2 at = vec2(clamp(own, -0.499 * SLOT_WIDTH, 0.499 * SLOT_WIDTH), min(up, SLOT_TOP - 0.001));
    vec3 going = vec3(max(towards.x * side, 0.03), towards.z, -towards.y);
    colour = mix(colour, light * recess(at, going), open);
  }

  // Overhead it is plain and dark, but for the one line down the middle.
  vec2 a = abs(q) * vec2(1.0, HALL_SQUASH);
  float overhead = up > 0.0 ? smoothstep(-0.2, 0.2, a.y - a.x) : 0.0;
  if (overhead > 0.001) {
    float span = grain / max(abs(towards.y), 0.05);
    float strip = 1.0 - smoothstep(0.014 - span, 0.014 + span, abs(q.x));
    vec3 ceiling = light * (0.002 + 0.42 * strip + 0.012 * exp(-abs(q.x) * 2.0));
    colour = mix(colour, ceiling, overhead);
  }

  return colour;
}

/* The one colour of the last stretch. It comes from the cool end of the lights, and drifts a little way along them and back. */
vec3 sereneField() {
  vec3 tint = spectrum(${num(SERENE.tint)} + ${num(SERENE.drift)} * sin(uTime * 0.04));
  return mix(tint, FORE, 0.1) * 0.38;
}

/* What distance fades to there: the same colour, paler and brighter. */
vec3 sereneMist() {
  return mix(sereneField(), FORE, 0.4) * 1.7;
}

/* How far along a point is from the middle of the nearest doorway in one wall. As with the hall's slots, the walls take turns. */
float fromDoor(float along, float side) {
  return (fract((along + (side > 0.0 ? 0.5 * SERENE_BAY : 0.0)) / SERENE_BAY) - 0.5) * SERENE_BAY;
}

/*
 * A doorway of light: a tall opening standing on the floor, with the
 * lean of the logo's uprights. Under 0 inside it. 'at' is how far along
 * from its middle, and how high above the floor.
 */
float door(vec2 at) {
  // It carries on a little below the floor, so its foot is square.
  vec2 size = vec2(0.5 * DOOR_WIDTH, 0.5 * DOOR_HEIGHT + 0.3);
  float middle = 0.5 * DOOR_HEIGHT - 0.3;
  vec2 d = abs(vec2(at.x - LEAN * (at.y - middle), at.y - middle)) - size + DOOR_ROUND;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - DOOR_ROUND;
}

/*
 * The light a doorway throws across the floor: a patch that leans away
 * down the corridor, and softens and fades the further it gets from its
 * wall. 'aside' is how far along from the doorway, 'before' how far out
 * in front of it.
 */
float thrown(float aside, float before) {
  float off = aside - 0.55 * before;
  off -= SERENE_BAY * floor(off / SERENE_BAY + 0.5);
  float soft = 0.06 + 0.16 * before;
  float span = 0.5 * DOOR_WIDTH + 0.08 * before;
  return (1.0 - smoothstep(span - soft, span + soft, abs(off)))
    * (1.0 - smoothstep(3.0, 5.4, before))
    * exp(-before * 0.2);
}

/*
 * The fourth stretch: a still, bright corridor. Everything in it is one
 * flat colour, soft at the corners, and the only other thing is light:
 * a leaning doorway of it in one wall and then the other, and the patch
 * each one throws across the floor. Nothing has a hard line or a fine
 * detail, and the far end is lost in a pale mist of the same colour.
 */
vec3 serene(vec3 p, vec2 q, vec3 towards, float away, out float gloss) {
  vec3 field = sereneField();
  vec3 light = FORE * 1.7;
  float along = p.z + uFlow;
  // The tunnel's own up is the scene's down.
  float up = -q.y;
  float grain = away * uPixel;
  #ifndef POLISH
    // What a piece mirrors is kept very soft here, where everything is bright against bright.
    grain = max(grain, 0.7);
  #endif
  float left = fromDoor(along, -1.0);
  float right = fromDoor(along, 1.0);
  gloss = 0.0;

  if (q.y > FLOOR - 0.03 - 0.006 * away) {
    // The floor: the same colour a shade deeper, deeper again along the
    // foot of each wall, with the doorways' light lying across it. It
    // has a soft sheen and no more.
    float fromLeft = max(SERENE_FOOT + q.x, 0.0);
    float fromRight = max(SERENE_FOOT - q.x, 0.0);
    float lit = min(thrown(left, fromLeft) + thrown(right, fromRight), 1.0);
    float tucked = 1.0 - 0.16 * (exp(-fromLeft * 1.5) + exp(-fromRight * 1.5));
    gloss = 0.04 + 0.34 * pow(1.0 - clamp(towards.y, 0.0, 1.0), 3.0);
    vec3 ground = field * 0.86 * tucked;
    return ground + (light * 0.8 - ground) * lit * 0.8;
  }

  float side = q.x > 0.0 ? 1.0 : -1.0;
  float own = side > 0.0 ? right : left;
  float other = side > 0.0 ? left : right;
  float wide = grain / max(abs(towards.x), 0.05);
  float height = up + FLOOR;

  // The walls: a little deeper towards the ceiling and at the foot, and
  // lifted a little where the doorway across the way lights them.
  float shade = 0.92 - 0.1 * smoothstep(1.2, 3.2, up) - 0.12 * exp(-height * 1.8);
  shade += 0.1 * exp(-other * other / 5.0) * (1.0 - smoothstep(1.0, 3.0, up));
  vec3 colour = field * shade;

  // The doorway, and the glow it leaves on the wall round it.
  float edge = door(vec2(own, height));
  float soft = 1.2 * max(wide, grain) + 0.01;
  colour += light * 0.16 * exp(-max(edge, 0.0) * 1.7);
  colour += (light - colour) * (1.0 - smoothstep(-soft, soft, edge));

  // Overhead it is the same colour again, a shade deeper.
  vec2 a = abs(q) * vec2(1.0, SERENE_SQUASH);
  float overhead = up > 0.0 ? smoothstep(-0.5, 0.5, a.y - a.x) : 0.0;
  colour += (field * 0.8 - colour) * overhead;

  return colour;
}

/*
 * What the wall looks like at a point on it, seen along a line of sight
 * from so far away. The widths are how much each measure round and along
 * the wall changes from one pixel to the next.
 */
vec3 surface(vec3 p, vec3 towards, float away, float roundWidth, float alongWidth, out float gloss) {
  vec2 q = p.xy - centre(p.z);
  float angle = atan(q.y, q.x);
  // Round the tube as a point on a circle, so nothing has a seam.
  vec2 ring = vec2(cos(angle), sin(angle));
  float along = p.z + uFlow;

  float calm = hallAt(p.z);
  float still = sereneAt(p.z);
  float dark = calm * (1.0 - still);
  float lined = latticeAt(p.z);
  float marbled = 1.0 - smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, p.z);

  gloss = 0.0;
  vec3 colour = vec3(0.0);
  if (marbled > 0.001) colour += marbled * marble(ring, along);
  if (lined > 0.001) colour += lined * lattice(angle, along, roundWidth, alongWidth);
  if (dark > 0.001) {
    float polish;
    colour += dark * hall(p, q, towards, away, calm, polish);
    gloss += dark * polish;
  }
  if (still > 0.001) {
    float sheen;
    colour += still * serene(p, q, towards, away, sheen);
    gloss += still * sheen;
  }
  return colour;
}

/* Distance sinks everything into the dark, a little less so past the first stretch. */
float sunk(float away, float z) {
  float clear = smoothstep(TO_LATTICE - BLEND, TO_LATTICE + BLEND, z);
  return exp(-away * mix(0.028, 0.019, clear));
}

/* A line of sight that never met the wall has nothing of the wall to show. */
float found(float t) {
  return 1.0 - smoothstep(0.8, 0.98, t / FAR);
}

/* At the very far end of a straight there is always a light. */
vec3 farLight(float t) {
  float end = smoothstep(0.55, 1.0, t / FAR);
  return end * end * mix(spectrum(uTime * 0.03 + 0.3), vec3(1.0), 0.55) * 1.6;
}

/*
 * What is left of a colour seen from so far off. Through most of the
 * tunnel distance sinks it into the dark. In the still corridor it is
 * lost in a pale mist instead, which is whiter the further off it is.
 * 'bright' is how far into that corridor the eye or the thing seen is.
 */
vec3 distant(vec3 colour, float t, float z, float bright) {
  vec3 dark = colour * sunk(t, z) * found(t) + farLight(t);
  if (bright < 0.001) return dark;
  vec3 mist = sereneMist();
  mist += (vec3(1.5) - mist) * 0.6 * smoothstep(0.45, 1.0, t / FAR);
  vec3 pale = colour + (mist - colour) * (1.0 - exp(-t * 0.022));
  return dark + (pale - dark) * bright;
}

#ifdef POLISH
/*
 * The light from the nearest few slots, hanging in the air in front of
 * them. Each is a thin sheet across the hall, brightest by its own wall,
 * and what a line of sight picks up is how much of the sheet it passes
 * through on its way to the wall.
 */
vec3 shafts(vec3 from, vec3 towards, float t) {
  if (hallAt(from.z) + hallAt(from.z + towards.z * t) < 0.01) return vec3(0.0);

  float run = abs(towards.z) < 0.001 ? 0.001 : towards.z;
  float onward = run > 0.0 ? 1.0 : -1.0;
  float total = 0.0;

  for (int wall = 0; wall < 2; wall++) {
    float side = wall == 0 ? -1.0 : 1.0;
    float shift = uFlow + (side > 0.0 ? 0.5 * BAY : 0.0);
    float first = (from.z + shift) / BAY - 0.5;
    first = run > 0.0 ? ceil(first) : floor(first);

    for (int i = 0; i < 3; i++) {
      float z = (first + float(i) * onward + 0.5) * BAY - shift;
      float met = (z - from.z) / run;
      // Only the sheets this side of the wall count.
      if (met <= t) {
        vec2 q = (from + towards * met).xy - centre(z);
        float fromWall = max(HALL - side * q.x, 0.0);
        float height = 1.0 - smoothstep(SLOT_TOP - 0.4, SLOT_TOP + 0.9, -q.y);
        float through = min(SLOT_WIDTH / abs(run), 5.0);
        total += exp(-fromWall * 0.8) * height * through
          * hallAt(z) * (1.0 - sereneAt(z)) * sunk(met, z);
      }
    }
  }

  return hallLight() * total * 0.05;
}
#endif

/*
 * What is seen looking from a point in a direction, both in the tunnel's
 * space. 'before' is how far the line of sight had already come when it
 * got to that point: nothing for the camera, and the distance to a piece
 * for what the piece mirrors.
 */
vec3 tunnel(vec3 from, vec3 towards, float before) {
  float t = reach(from, towards, STEPS);
  vec3 p = from + towards * t;
  float away = before + t;

  vec2 ring = normalize(p.xy - centre(p.z));
  float gloss;
  vec3 colour = surface(p, towards, away, length(fwidth(ring)), fwidth(p.z), gloss);
  // Looking into the still corridor, or out of it, the distance is bright.
  float bright = max(sereneAt(from.z), sereneAt(p.z));

  #ifdef POLISH
    if (gloss > 0.003) {
      // The floor mirrors what stands over it.
      vec3 back = vec3(towards.x, -towards.y, towards.z);
      vec3 start = p - vec3(0.0, 0.04, 0.0);
      float further = reach(start, back, 26);
      vec3 hit = start + back * further;
      float none;
      float all = away + further;
      vec3 seen = surface(hit, back, all, all * uPixel * 0.8, all * uPixel * 4.0, none);
      colour += gloss * distant(seen, further, hit.z, bright);
    }
  #endif

  colour = distant(colour, t, p.z, bright);

  #ifdef POLISH
    colour += shafts(from, towards, t);
  #endif

  return colour * (1.0 + uSurge * 0.9) * (1.0 - 0.4 * uHush);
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
  gl_FragColor = vec4(finish(tunnel(from, towards, 0.0)), 1.0);
  #include <colorspace_fragment>
}
`

const pieceVertex = /* glsl */ `
attribute vec3 aLook;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLook;
#ifdef SHEET
  varying vec3 vOwn;
  varying vec3 vFront;
#endif

void main() {
  #ifdef USE_INSTANCING
    mat4 placed = modelMatrix * instanceMatrix;
    vLook = aLook;
  #else
    // A sheet is on its own, and fully polished.
    mat4 placed = modelMatrix;
    vLook = vec3(1.0, 0.0, 0.0);
  #endif

  vec4 world = placed * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(placed) * normal;
  #ifdef SHEET
    vOwn = position;
    vFront = mat3(placed) * vec3(0.0, 0.0, 1.0);
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const pieceFragment = /* glsl */ `
${shared}
varying vec3 vWorld;
varying vec3 vNormal;
// How strongly it mirrors, how far its polish has been rubbed back, and how pale it is underneath.
varying vec3 vLook;
#ifdef SHEET
  uniform sampler2D uArt;
  // Where on the sheet this is, in the sheet's own measure, and which way its front faces.
  varying vec3 vOwn;
  varying vec3 vFront;
#endif

void main() {
  vec3 from = (uToTunnel * vec4(vWorld, 1.0)).xyz;
  vec3 view = normalize(vWorld - cameraPosition);
  float away = length(vWorld - cameraPosition);

  vec3 normal = normalize(vNormal);
  #ifdef SHEET
    // The front of a sheet is dead flat, whatever its rounded edges do to the shading next to them.
    bool front = vOwn.z > ${num(SHEET.depth / 2 - 0.0005)};
    if (front) normal = normalize(vFront);
  #endif
  // A rounded edge can be shaded as if it faced away. It is turned back to face the eye.
  normal = faceforward(normal, view, normal);

  // What the face mirrors, and what it simply faces. A polished piece is
  // nearly all the first, most strongly where it is seen edge on. One that
  // has been rubbed back shows more of the second, and a pale one is lit by
  // it. A fully polished piece has no use for the second, and is spared it.
  vec3 mirrored = tunnel(from, normalize(mat3(uToTunnel) * reflect(view, normal)), away);
  vec3 faced = vec3(0.0);
  if (vLook.y + vLook.z > 0.001) {
    faced = tunnel(from, normalize(mat3(uToTunnel) * normal), away);
  }
  float glance = clamp(1.0 - dot(-view, normal), 0.0, 1.0);
  float edgeOn = glance * glance * glance;

  // In the dark hall there is little to mirror, so everything mirrors it a little more strongly.
  float headOn = 0.07 + 0.1 * hallAt(from.z) * (1.0 - sereneAt(from.z));
  vec3 colour = mix(mirrored, faced, vLook.y * 0.6) * vLook.x * mix(headOn, 0.95, edgeOn);
  colour += faced * vLook.z * 0.55;

  // Far ones sink into the same dark as the wall.
  float clear = sunk(away, from.z);
  vec3 shown = finish(colour * clear);

  #ifdef SHEET
    if (front) {
      // The front carries a piece of work, lit from within like a screen,
      // under glass that picks up a little of the tunnel.
      vec2 uv = vOwn.xy / vec2(${num(SHEET.width)}, ${num(SHEET.height)}) + 0.5;
      vec3 art = texture2D(uArt, uv).rgb;
      vec3 glass = 1.0 - exp(-max(mirrored, 0.0) * 1.6);
      vec3 face = mix(art, glass, 0.05 + 0.5 * edgeOn);
      shown = mix(uGround, mix(uGround, face, clear), uFade);
    }
  #endif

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
  defines: { STEPS: 44, MOUTH: '', POLISH: '' },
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
  defines: { STEPS: 44, POLISH: '' },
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
  defines: { STEPS: 44, WAY_OUT: '', POLISH: '' },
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

/** A sheet with a piece of work on its front. Polished like the pieces everywhere else. */
export function sheetMaterial(art: Texture) {
  return new ShaderMaterial({
    uniforms: { ...uniforms, uArt: { value: art } },
    vertexShader: pieceVertex,
    fragmentShader: pieceFragment,
    defines: { STEPS: 16, SHEET: '' },
    toneMapped: false,
  })
}
