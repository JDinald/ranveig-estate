// materials.js: one shader for everything baked or glowing, and three.js's own
// standard material, patched, for gilt, glass and crystal. All of them share
// the same uniforms for the cut, the spread and the tint of rooms.

import * as THREE from 'three';
import { TIERS, ROOMS, PASSAGES } from '../layout.js';
import { LIT, SURFACES, DETAIL_ON_PALE } from './contract.js';

// ---------------------------------------------------------------- shared state

export const places = [...ROOMS, ...PASSAGES];
/** Row in the room texture. 0 is "no room". */
export const placeIndex = Object.fromEntries(places.map((r, i) => [r.id, i + 1]));

const ROWS = 256;
const roomData = new Uint8Array(ROWS * 4);
const roomTexture = new THREE.DataTexture(roomData, ROWS, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
roomTexture.needsUpdate = true;

/** The plan of each room, x0 x1 z0 z1, in the same rows. */
const planData = new Float32Array(ROWS * 4);
places.forEach((r, i) => planData.set([r.x0, r.x1, r.z0, r.z1], (i + 1) * 4));
const planTexture = new THREE.DataTexture(planData, ROWS, 1, THREE.RGBAFormat, THREE.FloatType);
planTexture.needsUpdate = true;

/** Tint one room or passage: a display colour and how strongly it covers the baked colour (0..1). */
export function tintPlace(id, hex, amount) {
  const i = placeIndex[id] * 4, c = new THREE.Color(hex);
  roomData[i] = c.r * 255; roomData[i + 1] = c.g * 255; roomData[i + 2] = c.b * 255; roomData[i + 3] = amount * 255;
  roomTexture.needsUpdate = true;
}

const FAR = 1e5;
const blank = new THREE.DataArrayTexture(new Uint8Array(4 * SURFACES.length).fill(128), 1, 1, SURFACES.length);
blank.needsUpdate = true;

const N = TIERS.length * 2;
export const shared = {
  uCut: { value: new THREE.Vector2(FAR, FAR) },        // everything with z above x, or y above y, is cut away
  uNotch: { value: new THREE.Vector4(-1, FAR, 0, 0) }, // cut away as well: |x| below x, z above y, height from z to w
  uBand: { value: new THREE.Vector2(-FAR, FAR) },      // the slice of y shown of things that run through all tiers
  uFill: { value: new THREE.Color('#2c2835') },
  uRooms: { value: roomTexture },
  uPlans: { value: planTexture },
  uLiftY: { value: new Float32Array(N) },              // heights, ascending, and how far each is moved up by the spread
  uLiftBy: { value: new Float32Array(N) },
  uDetail: { value: blank },
  uDetailInfo: { value: SURFACES.map(() => new THREE.Vector2(1, 0)) },   // repeats per metre, strength
};
[...TIERS].reverse().forEach((t, i) => { shared.uLiftY.value[i * 2] = t.floorY - 0.1; shared.uLiftY.value[i * 2 + 1] = t.ceilY + 0.1; });

export function setCut(z, y) { shared.uCut.value.set(z ?? FAR, y ?? FAR); }
/** notch: null or { half, z, y0, y1 }, a bay in the cut that lays the lift tree open. */
export function setNotch(n) { n ? shared.uNotch.value.set(n.half, n.z, n.y0, n.y1) : shared.uNotch.value.set(-1, FAR, 0, 0); }
export function setBand(lo, hi) { shared.uBand.value.set(lo ?? -FAR, hi ?? FAR); }
export function setLift(offsets) {                     // offsets: { T0: metres, ... }
  [...TIERS].reverse().forEach((t, i) => { shared.uLiftBy.value[i * 2] = shared.uLiftBy.value[i * 2 + 1] = offsets[t.id]; });
}

// ---------------------------------------------------------------- shader pieces

const glf = x => (Number.isInteger(x) ? `${x}.0` : String(x));      // a number as GLSL writes it

const VERT_HEAD = /* glsl */`
  attribute vec3 aInfo;                                // row of the room, surface class, gloss for paint without alpha
  uniform sampler2D uRooms;
  varying vec3 vWorld;
  varying vec3 vModel;                                 // as vWorld, before the spread: textures stick to the model
  flat varying vec4 vRoom;
  #ifdef WHOLE
    uniform float uLiftY[${N}];
    uniform float uLiftBy[${N}];
    float liftAt(float y) {
      if (y <= uLiftY[0]) return uLiftBy[0];
      for (int i = 1; i < ${N}; i++)
        if (y <= uLiftY[i]) return mix(uLiftBy[i - 1], uLiftBy[i], (y - uLiftY[i - 1]) / (uLiftY[i] - uLiftY[i - 1]));
      return uLiftBy[${N - 1}];
    }
  #endif
  vec4 place(vec3 p) {
    vec4 w = vec4(p, 1.0);
    #ifdef USE_INSTANCING
      w = instanceMatrix * w;
    #endif
    vModel = w.xyz;
    w = modelMatrix * w;
    #ifdef WHOLE
      vModel = w.xyz;
      w.y += liftAt(w.y);
    #endif
    vWorld = w.xyz;
    vRoom = texelFetch(uRooms, ivec2(int(aInfo.x + 0.5), 0), 0);
    return w;
  }`;

const FRAG_HEAD = /* glsl */`
  uniform vec2 uCut;
  uniform vec2 uBand;
  uniform vec4 uNotch;
  uniform float uShow;                                 // 0 hidden .. 1 there, as a fine dither
  varying vec3 vWorld;
  varying vec3 vModel;
  flat varying vec4 vRoom;
  void trim() {
    if (vWorld.z > uCut.x || vWorld.y > uCut.y) discard;
    if (abs(vWorld.x) < uNotch.x && vWorld.z > uNotch.y && vWorld.y > uNotch.z && vWorld.y < uNotch.w) discard;
    #ifdef WHOLE
      if (vWorld.y < uBand.x || vWorld.y > uBand.y) discard;
    #endif
    if (uShow < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uShow) discard;
  }
  vec3 roomTint(vec3 c) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return mix(c, vRoom.rgb * (l * 1.9 + 0.035), vRoom.a);
  }`;

const VERT = /* glsl */`
  ${VERT_HEAD}
  #ifdef TINT
    attribute vec3 aTint;
  #endif
  #ifdef OWN_SURFACE
    attribute float aSurface;
  #endif
  varying vec3 vCol;
  flat varying float vSurface;
  #ifdef LIT
    varying vec3 vN;
    varying vec3 vLight;
    varying float vGloss;
    /** Normals under any matrix, uneven scale and mirrors included: its cofactors, with the sign of the determinant. */
    vec3 turn(mat3 m, vec3 n) {
      vec3 a = cross(m[1], m[2]), b = cross(m[2], m[0]), c = cross(m[0], m[1]);
      return normalize((a * n.x + b * n.y + c * n.z) * sign(dot(m[0], a)));
    }
  #endif
  #ifdef GLOW
    uniform highp sampler2D uPlans;
    flat varying vec4 vPlan;
  #endif
  void main() {
    #ifdef GLOW
      vPlan = texelFetch(uPlans, ivec2(int(aInfo.x + 0.5), 0), 0);
    #endif
    vCol = color.rgb;                                  // linear as stored: no sRGB decoding
    #ifdef GLOW
      // full strength for what is painted at full brightness (lamps); the darker facets of a crystal keep their colour
      vCol *= mix(min(aTint.x, 1.0), aTint.x, smoothstep(0.5, 0.88, max(vCol.r, max(vCol.g, vCol.b))));
    #elif defined(LIT)
      vLight = aTint;                                  // the baked light at the spot; the fragment shader uses it
      mat3 m = mat3(modelMatrix);
      #ifdef USE_INSTANCING
        m = m * mat3(instanceMatrix);
      #endif
      vN = turn(m, normal);
      #ifdef USE_COLOR_ALPHA
        vGloss = color.a;
      #else
        vGloss = aInfo.z / 255.0;
      #endif
    #elif defined(TINT)
      vCol *= aTint;
    #endif
    #ifdef OWN_SURFACE
      vSurface = aSurface;                             // people: several classes in one mesh
    #else
      vSurface = aInfo.y;
    #endif
    gl_Position = projectionMatrix * viewMatrix * place(position);
  }`;

const FRAG = /* glsl */`
  ${FRAG_HEAD}
  uniform vec3 uFill;
  varying vec3 vCol;
  flat varying float vSurface;
  #ifdef LIT
    varying vec3 vN;
    varying vec3 vLight;
    varying float vGloss;
    vec3 shine(vec3 paint, float stroke) {             // stroke: surface detail, on the paint only
      vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld), L = normalize(vec3(${LIT.light.map(glf)}));
      #ifndef FILL
        if (dot(N, V) < 0.0) N = -N;                   // open pieces show both sides; the normals belong to the front
      #endif
      float hemi = mix(${glf(LIT.ground)}, ${glf(LIT.sky)}, N.y * 0.5 + 0.5);
      float key = ${glf(LIT.key)} * clamp((dot(N, L) + ${glf(LIT.wrap)}) / (1.0 + ${glf(LIT.wrap)}), 0.0, 1.0);
      vec3 base = paint * vLight * (hemi + key * vec3(${LIT.keyColour.map(glf)}));
      float spec = vGloss * ${glf(LIT.gloss)} * pow(max(dot(N, normalize(L + V)), 0.0), mix(${LIT.sharp.map(glf)}, vGloss));
      float rim = ${glf(LIT.rim)} * pow(1.0 - max(dot(N, V), 0.0), ${glf(LIT.rimPower)}) * (0.5 + 0.5 * N.y);
      return base * stroke + vLight * (spec * mix(vec3(1.0), paint, ${glf(LIT.ownColour)}) + rim);
    }
  #endif
  #ifdef DETAIL
    uniform mediump sampler2DArray uDetail;
    uniform vec2 uDetailInfo[${SURFACES.length}];
    float detail() {
      int s = int(vSurface + 0.5);
      vec3 n = abs(normalize(cross(dFdx(vModel), dFdy(vModel))));
      vec3 w = pow(n, vec3(4.0));
      w /= w.x + w.y + w.z;
      vec3 p = vModel * uDetailInfo[s].x;
      float t = texture(uDetail, vec3(p.zy, float(s))).r * w.x
              + texture(uDetail, vec3(p.x, -p.z, float(s))).r * w.y
              + texture(uDetail, vec3(p.xy, float(s))).r * w.z;
      return 1.0 + uDetailInfo[s].y * (2.0 * t - 1.0);
    }
  #endif
  #ifdef GLOW
    flat varying vec4 vPlan;
    /**
     * Looking down into a tier, through walls cut at uCut.y: true for light on the far side of the wall one looks through.
     * Its rims reach into the wall and would shine on the face of the cut.
     */
    bool behindWall() {
      if (uCut.y > 1e4 || vPlan.x == vPlan.y) return false;
      vec3 d = cameraPosition - vWorld;
      vec2 wall = vec2(d.x > 0.0 ? vPlan.y - 0.2 : vPlan.x + 0.2, d.z > 0.0 ? vPlan.w - 0.2 : vPlan.z + 0.2);
      vec2 gap = abs(wall - vWorld.xz), t = gap / max(abs(d.xz), vec2(1e-4));
      return (t.x < t.y ? gap.x : gap.y) < 1.6 && vWorld.y + d.y * min(t.x, t.y) < uCut.y;
    }
  #endif
  void main() {
    trim();
    #ifdef GLOW
      if (behindWall()) discard;
    #endif
    #ifdef FILL
      if (!gl_FrontFacing) {                           // the inside of a closed body: the flat face of the cut
        gl_FragColor = vec4(uFill, 0.0);               // alpha 0 marks it, the last pass draws the outline from that
        #include <colorspace_fragment>
        return;
      }
    #endif
    float stroke = 1.0;
    #ifdef DETAIL
      stroke = detail();
      // gentler on pale paint, where dark joints would stand out too much
      float pale = smoothstep(${glf(DETAIL_ON_PALE.from)}, ${glf(DETAIL_ON_PALE.to)}, dot(vCol, vec3(0.2126, 0.7152, 0.0722)));
      stroke = mix(stroke, 1.0, pale * ${glf(1 - DETAIL_ON_PALE.keep)});
    #endif
    #ifdef LIT
      vec3 c = shine(vCol, stroke);
    #else
      vec3 c = vCol * stroke;
    #endif
    #ifndef GLOW
      c = roomTint(c);
    #endif
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

// ---------------------------------------------------------------- materials

const cache = new Map();
const baked = new Set();
let detailOn = false;

/**
 * @param show the uniform { value } that fades this tier in and out
 * @param key  identifies that uniform, so that equal requests share one material
 * @param o    `many`: for instanced meshes. They get their own, or three looks the program up again at every change of kind.
 *             { draw, back, tinted, whole, lit, own (surface class per vertex), mat, glow }
 */
export function material(show, key, o) {
  const id = [key, o.draw, o.back, !!o.tinted, !!o.whole, !!o.lit, !!o.own, !!o.many, o.mat, o.draw === 'pbr' ? o.glow : ''].join('|');
  if (!cache.has(id)) cache.set(id, o.draw === 'pbr' ? pbr(show, o) : unlit(show, o));
  return cache.get(id);
}

function unlit(show, o) {
  const defines = {};
  if (o.tinted) defines.TINT = '';
  if (o.whole) defines.WHOLE = '';
  if (o.draw === 'glow') defines.GLOW = '';
  if (o.lit) defines.LIT = '';
  if (o.own) defines.OWN_SURFACE = '';
  if (o.back === 'fill') defines.FILL = '';
  const m = new THREE.ShaderMaterial({
    uniforms: { ...shared, uShow: show }, defines, vertexColors: true, vertexShader: VERT, fragmentShader: FRAG,
    side: o.back === 'cull' ? THREE.FrontSide : THREE.DoubleSide,
  });
  if (o.draw === 'baked') { baked.add(m); if (detailOn) m.defines.DETAIL = ''; }
  return m;
}

// Same numbers as PBR in blender/lib.py; the files carry them too, but instances are regrouped here.
const PBR = {
  gilt: { color: 0xc9a45c, metalness: 1, roughness: 0.36 },
  glass: { color: 0x9fc8c4, metalness: 0, roughness: 0.08, opacity: 0.16 },
  crystal: { color: 0x2fa874, metalness: 0, roughness: 0.18 },
};

/** Take colours and roughness from a model file, so that a change in Blender needs no change here. */
export function learnPbr(name, src) {
  if (!PBR[name] || !src?.isMeshStandardMaterial) return;
  Object.assign(PBR[name], { color: src.color.clone(), metalness: src.metalness, roughness: src.roughness, opacity: src.opacity, emissive: src.emissive.clone() });
}

function pbr(show, o) {
  const p = PBR[o.mat] ?? PBR.gilt, clear = (p.opacity ?? 1) < 1;
  const m = new THREE.MeshStandardMaterial({
    color: p.color, metalness: p.metalness, roughness: p.roughness, emissive: p.emissive ?? 0x000000,
    side: THREE.DoubleSide, transparent: clear, opacity: p.opacity ?? 1, depthWrite: !clear,
  });
  if (clear) {                                         // keep the mark of the cut in alpha
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  }
  if (o.whole) m.defines = { ...m.defines, WHOLE: '' };
  // Only for crystals that arrive as pbr; those of kind glow are held back in VERT.
  // A crystal at its full multiplier burns out and loses its facets, and gilt under a strongly coloured
  // lamp turns that colour altogether: both are held back here. Glass mirrors a warm sky and would turn olive: it is cooled, and
  // in the dome it mirrors less, so that the sky shows through. These numbers are ours, not the contract's.
  const glow = { value: o.mat === 'crystal' ? o.glow * 0.56 : o.glow }, mirror = o.mat === 'crystal' ? new THREE.Vector3(0.5, 0.5, 0.5) : o.mat === 'glass' ? new THREE.Vector3(0.58, 0.88, 1.0).multiplyScalar(o.whole ? 0.3 : 1) : new THREE.Vector3(1, 1, 1), keep = o.mat === 'gilt' ? 0.4 : 0.7;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, { uShow: show, uGlow: glow, uKeep: { value: keep }, uMirror: { value: mirror } });
    s.vertexShader = s.vertexShader
      .replace('void main() {', `${VERT_HEAD}\nattribute vec3 aTint; varying vec3 vTint;\nvoid main() { vTint = aTint;`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * place(position);\ngl_Position = projectionMatrix * mvPosition;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `${FRAG_HEAD}\nuniform float uGlow; uniform float uKeep; uniform vec3 uMirror; varying vec3 vTint;\nvoid main() { trim();`)
      // the light at the spot scales what the metal mirrors; what glows by itself is not dimmed
      .replace('#include <opaque_fragment>', 'outgoingLight = roomTint((outgoingLight - totalEmissiveRadiance) * mix(vec3(dot(vTint, vec3(0.2126, 0.7152, 0.0722))), vTint, uKeep) * uMirror) + totalEmissiveRadiance * uGlow;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `estate-pbr-${!!o.whole}`;
  return m;
}

/** The soft sky that gilt and crystal mirror: dark below, warm above, as in the pipeline's previews. */
export function makeEnvironment(renderer) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 d; void main() {
      float t = clamp((normalize(d).y * 0.5 + 0.5 - 0.05) / 0.7, 0.0, 1.0);
      gl_FragColor = vec4(mix(vec3(0.12, 0.09, 0.06), vec3(2.6, 2.2, 1.7), t), 1.0); }`,
  })));
  const gen = new THREE.PMREMGenerator(renderer), t = gen.fromScene(s, 0.02).texture;
  gen.dispose();
  return t;
}

// ---------------------------------------------------------------- surface detail

/** list: from contract.readSurfaces. Pictures are resampled to one size, as layers of one texture. */
export async function loadDetail(list, anisotropy = 4) {
  if (!list.length) return false;
  const S = 512, data = new Uint8Array(S * S * SURFACES.length * 4).fill(128);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, -1, 0, S);                 // the first row lies at height 0: turn the picture, so that its top is up on a wall
  await Promise.all(list.map(async o => {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error(`${o.url} did not load`)); img.src = o.url; });
    ctx.drawImage(img, 0, 0, S, S);                    // no await between draw and read: the canvas is shared
    data.set(ctx.getImageData(0, 0, S, S).data, o.index * S * S * 4);
    shared.uDetailInfo.value[o.index].set(1 / o.size, o.strength);
  }));
  const t = new THREE.DataArrayTexture(data, S, S, SURFACES.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  shared.uDetail.value = t;
  detailOn = true;
  for (const m of baked) { m.defines.DETAIL = ''; m.needsUpdate = true; }
  return true;
}
