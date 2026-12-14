/** Pointillist landscape for the onboarding panel, painted in coloured ASCII. Pure: no DOM. */

export type RGB = [number, number, number];

const mix = (a: RGB, b: RGB, t: number): RGB => {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};

/** Cheap smooth-ish noise in [0, 1], enough to break up flat colour bands. */
const noise = (u: number, v: number) => 0.5 + 0.25 * Math.sin(u * 17 + Math.sin(v * 11) * 2) + 0.25 * Math.sin(v * 23 + Math.cos(u * 9) * 2);

/** Wobble the sample point so shape edges look dabbed on, not cut out. */
const wobble = (x: number, y: number): [number, number] => [x + Math.sin(y * 97 + x * 31) * 0.008, y + Math.sin(x * 89 + y * 43) * 0.01];




const BALLOONS: { x: number; y: number; r: number; colors: [RGB, RGB] }[] = [
  { x: 0.36, y: 0.24, r: 0.15, colors: [[226, 70, 56], [246, 196, 80]] },
  { x: 0.74, y: 0.14, r: 0.08, colors: [[64, 104, 196], [236, 236, 228]] },
  { x: 0.82, y: 0.44, r: 0.06, colors: [[236, 130, 60], [120, 60, 120]] },
  { x: 0.12, y: 0.52, r: 0.045, colors: [[60, 150, 110], [246, 214, 90]] },
];

/** Hot-air balloons rising over a field: pastel sky, striped envelopes lit from the left, baskets on ropes. */
function balloons(x: number, y: number): RGB {
  const [u, v] = wobble(x, y);
  const n = noise(u, v);
  let c = mix([168, 200, 232], [246, 226, 196], v / 0.7 + (n - 0.5) * 0.3);
  const trees = 0.7 + 0.02 * Math.sin(u * 11) + 0.015 * Math.sin(u * 29);
  if (v > trees) c = mix([70, 118, 88], [112, 150, 100], n);
  const field = 0.75 + 0.03 * Math.sin(u * 4 + 1);
  if (v > field) c = mix(mix([214, 196, 110], [122, 166, 86], (v - field) * 3 + (n - 0.5) * 0.6), [176, 132, 70], Math.sin(u * 30 + v * 8) > 0.85 ? 0.3 : 0);

  // Balloons use the exact point (no wobble) so their outlines stay clean.
  for (const b of BALLOONS) {
    const dx = (x - b.x) / (b.r * 0.85);
    const dy = (y - b.y) / b.r;
    // Envelope: a half circle on top, then a smooth taper down to the mouth.
    const w = dy < 0 ? Math.sqrt(Math.max(0, 1 - dy * dy)) : 0.26 + 0.74 * Math.cos(Math.min(dy / 1.15, 1) * (Math.PI / 2));
    if (dy > -1 && dy < 1.15 && Math.abs(dx) < w) {
      const across = dx / w; // -1..1 across the envelope, so panels narrow toward the mouth
      const panel = Math.floor((across + 1) * 4);
      const shade = (across + 1) * 0.22 + Math.max(0, dy) * 0.12 - (dy < -0.4 && across < 0 ? 0.12 : 0);
      c = mix(b.colors[panel % 2], [36, 28, 40], shade + (n - 0.5) * 0.12);
      if (dy > 1.05) c = [70, 50, 44]; // mouth band
    }
    // Ropes from the mouth corners down to the basket, then the basket.
    const rope = 0.26 - ((dy - 1.15) / 0.3) * 0.08;
    if (dy >= 1.15 && dy < 1.45 && Math.abs(Math.abs(dx) - rope) < 0.05) c = [70, 52, 44];
    if (dy >= 1.45 && dy < 1.7 && Math.abs(dx) < 0.2) c = mix([166, 112, 62], [104, 66, 38], (dx / 0.2 + 1) / 2);
  }
  return c;
}

/** Lily pond: dense foliage with glimpses of sky, an arched footbridge, water with lily pads and a few flowers. */
function pond(x: number, y: number): RGB {
  const [u, v] = wobble(x, y);
  const n = noise(u, v);
  const leaf = noise(u * 3.1 + 7, v * 2.7);
  let c = mix([52, 104, 70], [138, 176, 104], n * 0.8 + (leaf - 0.5) * 0.6);
  if (leaf > 0.78 && v < 0.4) c = mix([206, 224, 228], [240, 236, 210], n); // sky through the leaves

  const water = 0.48;
  if (v > water) {
    // Foliage reflected, darker and bluer, broken by ripples.
    c = mix(mix([40, 92, 96], [96, 146, 130], noise(u, water * 2 - v)), [150, 196, 210], Math.sin(v * 110 + u * 6) > 0.8 ? 0.35 : 0);
    // Lily pads on a grid, at random spots, flatter and bigger toward the front.
    const gx = u * 16;
    const gy = v * 34;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const h = (k: number) => {
      const t = Math.sin(i * 127.1 + j * 311.7 + k) * 43758.5;
      return t - Math.floor(t);
    };
    const size = 0.18 + (v - water) * 0.6;
    const d = Math.hypot((gx - i - 0.25 - h(1) * 0.5) * 0.8, gy - j - 0.25 - h(2) * 0.5);
    if (h(0) < 0.6 && d < size) c = d < size * 0.35 && h(3) < 0.3 ? (h(4) < 0.5 ? [246, 200, 214] : [250, 246, 232]) : mix([92, 150, 76], [150, 186, 90], h(5));
  }

  // Footbridge: a shallow arch from edge to edge, deck, a rail above it, posts between.
  const t = (u - 0.5) / 0.55;
  const deck = 0.44 - 0.12 * (1 - t * t);
  if (v > deck && v < deck + 0.035) c = mix([176, 206, 186], [120, 160, 140], (v - deck) / 0.035);
  if (v > deck + 0.035 && v < deck + 0.08 && v < water + 0.04) c = mix(c, [24, 48, 44], 0.5); // shadow under the deck
  const rail = deck - 0.07;
  if (Math.abs(v - rail) < 0.008 || (v > rail && v < deck && Math.abs(((u * 18) % 1) - 0.5) < 0.09)) c = [196, 222, 204];
  return c;
}

/** Orchard: identical fruit trees in neat rows running to the horizon, each one a copy of the next. */
function orchard(x: number, y: number): RGB {
  const [u, v] = wobble(x, y);
  const n = noise(u, v);
  const horizon = 0.36;
  let c = mix([172, 204, 232], [242, 232, 204], v / horizon + (n - 0.5) * 0.3);
  if (v > horizon - 0.03 + 0.015 * Math.sin(u * 7)) c = mix([128, 164, 150], [160, 184, 150], n); // far hills
  if (v > horizon) {
    // Ground in perspective: mown aisles between the rows, lighter grass under the trees.
    const z = 0.5 / (v - horizon);
    const wx = (u - 0.5) * z / 0.5;
    const lane = Math.abs(((wx % 1) + 1) % 1 - 0.5);
    c = mix(mix([150, 188, 92], [104, 152, 74], Math.min(1, (v - horizon) * 2) + (n - 0.5) * 0.4), [196, 196, 110], lane > 0.32 ? 0.3 : 0);
  }
  // Trees nearest first, so the first hit wins and near trees hide far ones.
  for (let z = 1.6; z < 14; z += 1.2) {
    for (let k = -5; k < 5; k++) {
      const sx = 0.5 + ((k + 0.5) * 0.5) / z;
      const base = horizon + 0.5 / z;
      const r = 0.1 / z;
      const cy = base - 0.11 / z - r * 0.8;
      const dx = (x - sx) / (r * 0.95);
      const dy = (y - cy) / r;
      if (dx * dx + dy * dy < 1) {
        const fruit = Math.sin(dx * 9 + 1) * Math.sin(dy * 9 + 2) > 0.8 && z < 6;
        return fruit ? [218, 72, 48] : mix([118, 170, 80], [40, 92, 52], (dx + 1) * 0.3 + (dy + 1) * 0.2 + (n - 0.5) * 0.2);
      }
      if (Math.abs(x - sx) < Math.max(0.006, 0.02 / z) && y > cy + r * 0.6 && y < base) return mix([96, 66, 46], [64, 44, 32], n);
      // Shadow pooled at the foot of each tree, to the right.
      const sdx = (x - sx - r * 0.3) / (r * 1.1);
      const sdy = (y - base) / (r * 0.25);
      if (sdx * sdx + sdy * sdy < 1 && y > horizon) c = mix(c, [52, 92, 56], 0.5);
    }
  }
  return c;
}

/** Lake: shoreline trees on a bright sky, mirrored in the water below. */
function lake(x: number, y: number): RGB {
  const [u, v0] = wobble(x, y);
  const shore = 0.5;
  // Below the shoreline, sample the mirror image with a ripple.
  const v = v0 > shore ? shore - (v0 - shore) + Math.sin(v0 * 120) * 0.006 : v0;
  const n = noise(u, v);
  let c = mix([180, 210, 232], [246, 232, 200], v / 0.45 + (n - 0.5) * 0.3);
  const ridge = 0.36 + 0.04 * Math.sin(u * 4);
  if (v > ridge) c = mix([110, 150, 140], [150, 176, 150], n);
  for (const t of [{ x: 0.22, w: 0.1, top: 0.08 }, { x: 0.5, w: 0.07, top: 0.16 }, { x: 0.78, w: 0.11, top: 0.05 }]) {
    const r = Math.hypot((u - t.x) / t.w, (v - (t.top + shore) / 2) / ((shore - t.top) / 2));
    if (r < 1) c = mix([40, 96, 64], [120, 166, 84], n * 0.7 + (u < t.x ? 0.3 : 0));
  }
  if (v0 > shore) c = mix(mix(c, [44, 96, 146], 0.5), [210, 230, 240], Math.sin(v0 * 90) > 0.9 ? 0.4 : 0);
  return c;
}

/** One scene per onboarding slide, in slide order. */
export const SCENES = [lake, balloons, pond, orchard];

/** Accent dots scattered over everything, the way pointillists set complementary colours side by side. */
const ACCENTS: RGB[] = [
  [236, 140, 64],
  [72, 110, 196],
  [232, 172, 176],
  [248, 240, 214],
  [196, 64, 48],
];

export const CHARS = ".:;+*o%#";

/** Colour of one dot: the base colour jittered, or now and then an accent. `r1`, `r2` are uniform randoms. */
export function dot(base: RGB, r1: number, r2: number): RGB {
  if (r1 < 0.12) return mix(base, ACCENTS[Math.floor(r2 * ACCENTS.length)], 0.7);
  const j = (r2 - 0.5) * 70;
  return [base[0] + j, base[1] + j * 0.8, base[2] + j * 0.6];
}

export const css = ([r, g, b]: RGB, k = 1) => `rgb(${Math.round(r * k)} ${Math.round(g * k)} ${Math.round(b * k)})`;
