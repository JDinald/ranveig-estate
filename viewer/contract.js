// contract.js: the only place that knows what the model files mean.
// It follows blender/README.md, section 11. If a key, a kind or a file name
// changes there, change it here and nowhere else. No three.js in this file, so
// that tools/check-models.mjs can run it in plain Node.

import { TIERS } from '../layout.js';

const query = name => { try { return new URLSearchParams(location.search).get(name); } catch { return null; } };

/** For a test on this machine: `?sample=1` takes these parts from _sample/ and the rest from models/. */
const SAMPLE = query('sample') === '1' ? ['people', 'T2b'] : [];

/** The model files, in the order they are asked for. What fills the first view comes first, the people last. */
export const PARTS = [
  ...['T1a', 'T2a', 'atrium', 'T0', 'T3', 'exterior', 'T4', 'T1b', 'T2b', 'people'].map(id => {
    const t = TIERS.find(t => t.id === id);
    return { id, file: `models/${id}.glb`, name: t?.name ?? { atrium: 'Lift tree', exterior: 'Dome and ground', people: 'People' }[id], tier: !!t, people: id === 'people' };
  }),
].map(p => (SAMPLE.includes(p.id) ? { ...p, file: `_sample/${p.id}.glb` } : p));

/** Optional surface detail: greyscale pictures with a mean of 0.5. */
// For comparing texture sets: `?tex=tex-b` reads models/tex-b/ instead. Own folders only; anything else is ignored.
const texTrial = /^tex-[a-z0-9]+$/.test(query('tex') ?? '') ? query('tex') : null;
export const TEXTURE_FOLDER = `models/${texTrial ?? 'tex'}/`;
export const TEXTURE_LIST = TEXTURE_FOLDER + 'surfaces.json';
/**
 * Detail is gentler on pale paint, where dark joints would stand out too much: between these two
 * brightnesses of the painted colour (linear, Rec. 709 weights) its strength falls from all of it to `keep` of it.
 */
export const DETAIL_ON_PALE = { from: 0.40, to: 0.80, keep: 0.40 };

/** Surface classes. The position in this list is what the shader sees. */
export const SURFACES = ['stone', 'concrete', 'rock', 'metal', 'wood', 'cloth', 'plain', 'armour'];   // add at the end only

/**
 * Lit pieces: nodes with `lit: true`, figures and props whose COLOR_0 is paint without light, with gloss in its alpha.
 * The page lights them. All numbers of that light are here, linear; the formula is in materials.js.
 */
export const LIT = {
  light: [-0.35, 0.80, 0.50],                          // toward the light, world space, normalised in the shader
  ground: 0.10, sky: 1.00,                             // light from below and from above
  key: 1.10, wrap: 0.05,                               // the lamp, and how far it reaches round the form
  keyColour: [1.16, 1.00, 0.80],                       // colour of the lamp: on the key light only, not on sky, highlight or rim
  gloss: 1.50, sharp: [8, 34], ownColour: 0.62,        // highlight: strength, exponent at gloss 0 and 1, share of the paint's colour
  rim: 0.12, rimPower: 3,
  metalGloss: 0.8,                                     // for surface metal when COLOR_0 has no alpha; everything else 0
};
const CAN_BE_LIT = ['inst', 'solid', 'sheet'];

// draw: which material family. back: what the back of a face shows.
//   fill  the flat colour of a cut (closed bodies)
//   cull  nothing
//   both  the same as the front (open sheets)
const KINDS = {
  solid: { draw: 'baked', back: 'fill' },
  skin:  { draw: 'baked', back: 'cull' },
  sheet: { draw: 'baked', back: 'both' },
  inst:  { draw: 'baked', back: 'fill', tinted: true },
  glow:  { draw: 'glow',  back: 'cull' },
  pbr:   { draw: 'pbr',   back: 'both', tinted: true },
  anim:  { draw: null },
  figure: { draw: null, tinted: true },                // a person stands here; the meshes are in people.glb
};
const VALUES = {
  kind: v => v in KINDS,
  figure: v => typeof v === 'string' && v !== '',
  room: v => typeof v === 'string',
  tier: v => v === '' || TIERS.some(t => t.id === v),
  surface: v => SURFACES.includes(v),
  glow: v => typeof v === 'number',
  tint: v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite),
  mat: v => ['gilt', 'glass', 'crystal'].includes(v),
  two: v => typeof v === 'boolean',
  layer: v => v === 'ceiling',
  part: v => v === 'shell' || v === 'rock',
  lit: v => typeof v === 'boolean',
};

/**
 * What to do with a node, read from its extras.
 * @returns null when the node carries no kind; otherwise a description, with
 * everything this viewer does not understand listed in `unknown`.
 */
export function interpret(extras) {
  if (!extras || extras.kind === undefined) return null;
  const unknown = [];
  for (const [k, v] of Object.entries(extras)) {
    if (!(k in VALUES)) unknown.push(k);
    else if (!VALUES[k](v)) unknown.push(`${k}=${JSON.stringify(v)}`);
  }
  const lit = extras.lit === true && CAN_BE_LIT.includes(extras.kind) && !extras.part;
  if (extras.lit === true && !lit) unknown.push(`lit on ${extras.part ?? extras.kind}`);
  const base = KINDS[extras.kind] ?? KINDS.sheet;      // unknown kind: draw it plainly, both sides
  return {
    kind: extras.kind,
    figure: extras.figure ?? null,
    draw: base.draw,
    back: extras.two ? 'both' : base.back,
    room: extras.room ?? null,
    tier: TIERS.some(t => t.id === extras.tier) ? extras.tier : null,
    surface: Math.max(0, SURFACES.indexOf(extras.surface ?? 'plain')),
    // glow is never tinted by the light around it: implants and lamps keep their colour
    tint: (base.tinted || lit) && VALUES.tint(extras.tint) ? extras.tint : [1, 1, 1],
    glow: typeof extras.glow === 'number' ? extras.glow : 1,
    mat: base.draw === 'pbr' ? extras.mat ?? 'gilt' : null,
    ceiling: extras.layer === 'ceiling',
    rock: extras.part === 'rock',
    lit,
    unknown,
  };
}

/**
 * A mesh of people.glb as it is drawn for one placement: what it is comes from the mesh, where it belongs
 * and the light that falls on it from the placement. A glow keeps its own colour.
 */
export const placed = (mesh, at) => ({
  ...mesh, room: at.room, tier: at.tier, ceiling: at.ceiling, tint: mesh.lit || mesh.draw === 'pbr' ? at.tint : [1, 1, 1],
});

/** Clips are named like the node they move, `<part>.<name>`; they start at 0 and loop. */
export const clipBelongsTo = (clipName, part) => clipName.startsWith(part + '.');

/**
 * surfaces.json, read tolerantly because its form is not settled yet.
 * Accepts { stone: {file, size, strength} }, the same under `surfaces`, or a list with `surface` or `name`.
 * @returns [{ index, url, size (metres per repeat), strength }]
 */
export function readSurfaces(json) {
  const src = json.surfaces ?? json;
  const rows = Array.isArray(src) ? src.map(o => [o.surface ?? o.name ?? o.id, o]) : Object.entries(src);
  const out = [];
  for (const [name, o] of rows) {
    const index = SURFACES.indexOf(name);
    if (index < 0 || o === null) continue;
    const rec = typeof o === 'string' ? { file: o } : o;
    const file = rec.file ?? rec.texture ?? rec.src ?? rec.image ?? `${name}.png`;
    if (typeof file !== 'string' || /^[a-z]+:|^\/|\.\./i.test(file)) continue;   // own files only
    out.push({
      index,
      url: TEXTURE_FOLDER + file.replace(/^(\.\/)?(models\/)?(tex\/)?/, ''),
      size: Number(rec.tile ?? rec.size ?? rec.metres ?? rec.meters ?? rec.scale) || 4,
      strength: Number(rec.strength ?? 0.3),
    });
  }
  return out;
}
