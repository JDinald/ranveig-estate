// main.js: puts the viewer together. All state lives in `state`; an action
// changes it, calls apply() to push it into the scene and the page, and then
// frame() to move the camera. A picture is drawn only when something changed.
//
//   layout.js            rooms, tiers, people: the single source of truth
//   viewer/contract.js   what the model files mean
//   viewer/model.js      loading, merging, instancing, moving parts
//   viewer/materials.js  shaders: cut, tint of rooms, surface detail
//   viewer/picture.js    renderer, sky, bloom, outline of the cut
//   viewer/camera.js     orbit and walk, framing
//   viewer/labels.js     names in the model
//   viewer/panels.js     room list, card, people
//   viewer/lang.js       the texts in the language that is on; viewer/ru.js holds the Russian ones

import * as THREE from 'three';
import { FOOT, ROCK, SECTION_Z, BOTTOM, TIERS, ROOMS, VOIDS, LEVELS, tier } from './layout.js';
import { PARTS } from './viewer/contract.js';
import { createModel, cull, loadAll, loadSurfaceDetail } from './viewer/model.js';
import { places, setBand, setCut, setLift, setNotch, tintPlace } from './viewer/materials.js';
import { Picture } from './viewer/picture.js';
import { Rig, fit } from './viewer/camera.js';
import { onLang, russian, say, t, translatePage } from './viewer/lang.js';
import { Labels } from './viewer/labels.js';
import { buildCredits } from './viewer/credits.js';
import { $, buildPeople, buildTree, drawCard, drawTree, el, firstHit, tiersOf } from './viewer/panels.js';

const SPREAD = 9;                                      // metres between neighbouring tiers when fully pulled apart
const EYE = 1.7;
const placeById = Object.fromEntries(places.map(r => [r.id, r]));
const isTier = id => TIERS.some(t => t.id === id);
const dirs = {
  section: new THREE.Vector3(0, 0.07, 1).normalize(),
  room: new THREE.Vector3(0, 0.16, 1).normalize(),
  angled: new THREE.Vector3(0.38, 1.02, 1).normalize(),
  house: new THREE.Vector3(0.62, 0.42, 1).normalize(),
  plan: new THREE.Vector3(0, 1, 0),
  outside: new THREE.Vector3(0.58, 0.16, 1).normalize(),
};
const still = matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  view: 'section',                                     // section | angled | plan | outside | inside
  focus: null,                                         // null, a level or a tier
  room: null, hover: null, query: '',
  cut: true, cutZ: SECTION_Z, spread: 0,
  dome: true, labels: true, origin: false, bloom: true, motion: !still.matches,
  sheet: null,                                         // narrow screens: rooms | view
  side: null,                                          // people | credits: the panel at the right when no room is open
  debug: false,
  before: null,                                        // what was shown before stepping inside
};
const offsets = Object.fromEntries(TIERS.map(t => [t.id, 0]));

let model, picture, rig, labels, outline, ghost;
let width = 1, height = 1, dirty = true, relabel = true, loading = true;
const sceneBox = new THREE.Box3();

// ---------------------------------------------------------------- what is shown

const focusTiers = () => (!state.focus ? TIERS : isTier(state.focus) ? [tier(state.focus)] : tiersOf(state.focus));
const oneTier = () => (isTier(state.focus) ? tier(state.focus) : null);
const cutting = () => state.cut && state.view !== 'inside';
/** Looking down into a tier: no ceilings, walls cut off below them. */
const openTop = () => (state.view === 'plan' || state.view === 'angled') && !!oneTier();
const onCut = r => cutting() && r.z0 < state.cutZ && r.z1 >= state.cutZ;

function shownTiers() {
  if (state.view === 'inside') return TIERS;           // sightLines() leaves out what the slabs hide
  if (state.view === 'outside' && state.dome && exteriorBox()) return [TIERS[0]];
  return focusTiers();
}

function exteriorBox() {
  const b = new THREE.Box3();
  for (const c of model.chunks) if (c.home === 'exterior') for (const cell of c.cells) b.union(cell.box);
  return b.isEmpty() ? null : b;
}

const WELL = VOIDS.find(v => v.id === 'well'), BAY = 5.4;
const bayOpen = () => state.view === 'section' && cutting() && state.cutZ > WELL.z1 - 0.1 && state.cutZ <= 4;
const fades = {};                                      // where each group's visibility is heading

/** Stars and planet where there is a sky: round the whole house, and through the dome's glass. Never behind the section. */
function skyOn() {
  if (state.view === 'inside') return placeById[state.room].tier === 'T0';
  return state.view === 'outside' || (state.view === 'angled' && !state.focus);
}

function applyScene() {
  const shown = new Set(shownTiers().map(t => t.id)), t = oneTier(), top = openTop();
  const domeOn = state.dome && (state.view === 'inside' ? shown.has('T0') : !state.focus && state.view !== 'plan');
  for (const id in model.groups) {
    fades[id] = id === 'atrium' ? 1 : id === 'exterior' ? +domeOn : +shown.has(id);
    model.groups[id].position.y = offsets[id] ?? 0;
  }
  const cutZ = cutting() ? state.cutZ : null;
  const cutY = top ? t.floorY + offsets[t.id] + (state.view === 'plan' ? Math.min(t.height - 0.6, 6) : t.height - 0.5) : null;
  setCut(cutZ, cutY);
  // with the cut just before the well, a bay in it lays the lift tree open from the crown to the foot
  setNotch(bayOpen() ? { half: BAY, z: WELL.z1 - 0.1, y0: tier('T4').ceilY + offsets.T4 - 1.3, y1: offsets.T0 + 1.5 } : null);
  setLift(offsets);
  // things that run through the whole house show only the stretch that belongs to the tiers in view
  const ts = shownTiers(), high = ts[0], low = ts[ts.length - 1];
  const out = state.view === 'outside' && exteriorBox();
  if (out && state.dome) setBand(Math.min(out.min.y, high.slabBottom) + offsets.T0 - 0.1, null);      // the lift tree ends at the ground
  else if (ts.length === TIERS.length || state.view === 'outside') setBand(null, null);
  else setBand(low.slabBottom + offsets[low.id], high.id === 'T0' ? null : high.ceilY + offsets[high.id]);

  sceneBox.makeEmpty();
  const b = new THREE.Box3();
  for (const c of model.chunks) {
    for (const cell of c.cells) {
      let on = !(top && cell.ceiling);
      if (on) {
        b.copy(cell.box).translate(new THREE.Vector3(0, offsets[c.home] ?? 0, 0));
        if (cutZ !== null && b.min.z >= cutZ) on = false;
        if (cutY !== null && b.min.y >= cutY) on = false;
        if (on && fades[c.home]) {
          if (cutZ !== null) b.max.z = Math.min(b.max.z, cutZ);
          if (cutY !== null) b.max.y = Math.min(b.max.y, cutY);
          if (c.home === 'exterior' || c.home === 'atrium') b.max.y += offsets.T0;
          sceneBox.union(b);
        }
      }
      cell.on = on;
    }
  }
  if (sceneBox.isEmpty()) sceneBox.set(new THREE.Vector3(FOOT.x0, BOTTOM, FOOT.z0), new THREE.Vector3(FOOT.x1, 12, FOOT.z1));
  sceneBox.expandByScalar(2);
  picture.sky.material.uniforms.uStars.value = skyOn() ? 1 : 0;
  picture.scene.environmentIntensity = 1;
  tintRooms();
  drawOutlines();
  dirty = relabel = true;
}

function tintRooms() {
  for (const r of places) {
    let hex = '#f2e2c4', k = 0;
    if (state.origin && r.origin) { hex = r.origin === 'picture' ? '#d9a441' : '#4a9dff'; k = 0.62; }
    if (state.view !== 'inside') {
      if (r.id === state.hover) k = k ? 0.9 : 0.3;
      else if (r.id === state.room) k = k ? 0.8 : 0.12;
    }
    tintPlace(r.id, hex, k);
  }
}

function makeOutline(color, opacity) {
  const m = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }));
  m.renderOrder = 10;
  m.frustumCulled = false;
  m.visible = false;
  picture.scene.add(m);
  return m;
}

function drawOutlines() {
  const shown = new Set(shownTiers().map(t => t.id));
  for (const [line, id] of [[outline, state.room], [ghost, state.hover === state.room ? null : state.hover]]) {
    const r = placeById[id];
    line.visible = !!r && state.view !== 'inside' && state.view !== 'outside' && shown.has(r.tier) && !(cutting() && r.z0 >= state.cutZ);
    if (!line.visible) continue;
    const z1 = cutting() ? Math.min(r.z1, state.cutZ) : r.z1, y1 = Math.min(r.h, state.view === 'plan' ? 6 : r.h);
    const y = r.floorY + offsets[r.tier], face = onCut(r) && picture.camera.position.z > state.cutZ;
    line.position.set(r.cx, y + y1 / 2, (r.z0 + z1) / 2);
    line.scale.set(r.w - 0.8, y1, z1 - r.z0 - 0.8);
    // only the frame of the opening: on the cut, or along the tops of the walls when looking down
    if (face) { line.position.z = z1 - 0.02; line.scale.z = 0.001; } else if (openTop()) { line.position.y = y + (state.view === 'plan' ? 6 : r.h - 0.5); line.scale.y = 0.001; }
  }
}

// ---------------------------------------------------------------- framing

const narrow = () => width <= 900;

/** The part of the page that the interface leaves free, as insets in pixels. */
function freeArea() {
  const box = id => { const e = $(id); return e.offsetParent === null && getComputedStyle(e).display === 'none' ? null : e.getBoundingClientRect(); };
  const ins = { l: 14, r: 14, t: $('tabs').getBoundingClientRect().bottom + 8, b: 14 };
  const right = box('card') ?? box('people') ?? box('credits');
  if (narrow()) {
    ins.b = height - $('dock').getBoundingClientRect().top + 8;
    for (const id of ['card', 'people', 'credits', 'rooms', 'view']) {
      const b = box(id);
      if (!b) continue;
      if (b.width < width * 0.7) ins.r = width - b.left + 8; else ins.b = height - b.top + 8;
    }
    if (!$('legend').hidden) ins.t = $('legend').getBoundingClientRect().bottom + 6;
  } else {
    ins.l = $('rooms').getBoundingClientRect().right + 16;
    ins.b = height - $('view').getBoundingClientRect().top + ($('hint').classList.contains('gone') ? 14 : 38);
    if (right) ins.r = width - right.left + 14;
    if (!$('legend').hidden) ins.t = $('legend').getBoundingClientRect().bottom + 8;
  }
  const kx = Math.min(1, width * 0.72 / (ins.l + ins.r)), ky = Math.min(1, height * 0.72 / (ins.t + ins.b));
  return { l: ins.l * kx, r: ins.r * kx, t: ins.t * ky, b: ins.b * ky };
}

/**
 * Where one stands first in the rooms whose front wall is a bad place (furniture, a gallery, a wall of cells).
 * [x, z, height]: x and z from -1 to 1 across the room, the look goes through its middle. Steps bring the eye down to EYE.
 */
const STAND = {
  conservatory: [1, 1, 3.4], gardens: [0, 0.95, 3], hangar: [1, 1], 'flight-deck': [1, -1], 'cargo-dock': [-1, 1], 'traffic-control': [-1, -1], 'guard-hall': [-1, 0], 'vehicle-lock': [1, 0],
  'family-suites': [1, 0], 'specialists-south': [-1, 0], 'specialists-north': [-1, 0],
  'mess-hall': [1, 1], 'workers-south': [-1, 0],
  'assembly-hall': [1, -1], 'ranveig-works': [-1, 0],
  baths: [-1, 0], warehouse: [-1, 0], 'workers-north': [1, 0], 'workers-west': [1, 0],
  'air-plant': [-1, 0], 'convict-block': [-1, 0], infirmary: [-1, 0], 'water-works': [-1, 0],
  arena: [-1, 0], 'einherjar-barracks': [0, 1, 6.2], magazine: [-1, 0], 'soldiers-mess': [-1, -1],
};

function pose() {
  const ins = freeArea(), go = (box, dir, fov = 26) => fit(box, dir, fov, width, height, ins);
  const at = (r, z1, y0, y1) => new THREE.Box3(new THREE.Vector3(r.x0, r.floorY + offsets[r.tier] + y0, r.z0), new THREE.Vector3(r.x1, r.floorY + offsets[r.tier] + y1, z1));
  const r = placeById[state.room], t = oneTier();

  if (state.view === 'inside') {                       // near the front wall, looking to the back, where the main piece stands
    const y0 = r.floorY + offsets[r.tier], stand = STAND[r.id];
    let x, y, z, look;
    if (stand) {
      const [sx, sz, h = Math.min(4.4, r.h * 0.52)] = stand, dx = sx * (r.w / 2 - 2), dz = sz * (r.d / 2 - 2);
      x = r.cx + dx; y = y0 + h; z = (r.z0 + r.z1) / 2 + dz;
      look = new THREE.Vector3(-1.15 * dx, 1.2 - h, -1.15 * dz);
    } else {
      x = r.cx + (r.w > 14 ? r.w * 0.16 : 0); y = y0 + EYE; z = r.z1 - (r.d > 24 ? 4 : 1.4);
      look = new THREE.Vector3(r.cx - r.w * 0.05 - x, r.h * 0.07, r.z0 + 2 - z);
    }
    const s = new THREE.Spherical().setFromVector3(look.negate());
    return { x, y, z, theta: s.theta, phi: s.phi, r: 0.01, fov: width < height ? 74 : 58, ox: (ins.r - ins.l) / 2, oy: (ins.b - ins.t) / 2 };
  }
  if (state.view === 'outside') {
    const e = state.dome && exteriorBox(), y = offsets.T0;
    const b = e ? new THREE.Box3(new THREE.Vector3(Math.max(e.min.x, -75), -6 + y, Math.max(e.min.z, -55)), new THREE.Vector3(Math.min(e.max.x, 75), 62 + y, Math.min(e.max.z, 50)))
      : new THREE.Box3(new THREE.Vector3(FOOT.x0 - ROCK, BOTTOM - ROCK, FOOT.z0 - ROCK), new THREE.Vector3(FOOT.x1 + ROCK, 12 + y, FOOT.z1 + ROCK));
    return go(b, dirs.outside, 42);
  }
  if (r) {
    if (state.view === 'plan') {
      const b = at(r, r.z1, 0, 3), pad = Math.max(3, (34 - Math.max(r.w, r.d)) / 2);
      b.min.x -= pad; b.max.x += pad; b.min.z -= pad; b.max.z += pad;
      return go(b, dirs.plan);
    }
    if (onCut(r)) return go(at(r, state.cutZ, -1.5, r.h + 0.5), state.view === 'angled' && !t ? dirs.house : t && state.view === 'angled' ? dirs.angled : dirs.room);
    return go(at(r, r.z1, 0, r.h), state.view === 'section' ? dirs.room : dirs.angled);
  }
  if (state.view === 'plan') {
    const y = t.floorY + offsets[t.id];
    return go(new THREE.Box3(new THREE.Vector3(FOOT.x0 - 3, y, FOOT.z0 - 3), new THREE.Vector3(FOOT.x1 + 3, y + 6, FOOT.z1 + 3)), dirs.plan);
  }
  const ts = focusTiers(), high = ts[0], low = ts[ts.length - 1], whole = !state.focus;
  const side = whole ? (narrow() ? 7 : 13) + 2 : 3;
  const peak = whole && state.dome ? Math.min(exteriorBox()?.max.y ?? (model.loaded.exterior ? 13 : 42), 42) : high.ceilY + 1;      // room for the dome that is still on its way
  const b = new THREE.Box3(
    new THREE.Vector3(FOOT.x0 - side, (whole ? BOTTOM - ROCK : low.floorY - 2) + offsets[low.id], FOOT.z0),
    new THREE.Vector3(FOOT.x1 + (whole ? 8 : 3), peak + offsets[high.id], cutting() ? state.cutZ : FOOT.z1));
  return go(b, state.view === 'section' ? dirs.section : t ? dirs.angled : dirs.house);
}

function frame(instant = false) {
  const inside = state.view === 'inside';
  if (inside) {
    const r = placeById[state.room], on = tier(r.tier);
    rig.walkBox = { x0: FOOT.x0 + 1, x1: FOOT.x1 - 1, z0: FOOT.z0 + 1, z1: FOOT.z1 - 1, eye: on.floorY + offsets[r.tier] + EYE };
  }
  rig.mode = inside ? 'walk' : 'orbit';
  rig.flat = state.view === 'plan';
  if (!instant) $('hint').classList.add('gone');
  rig.flyTo(pose(), instant);
  dirty = relabel = true;
}

// ---------------------------------------------------------------- actions

function setView(v) {
  if (v === 'inside' && !placeById[state.room]) {
    if (narrow()) state.sheet = 'rooms';
    apply();
    return tell(() => t('chooseFirst'));
  }
  const was = state.view;
  if (was === 'inside' && v === state.before?.view) return stepOut();      // back to where the user came from
  if (v === 'inside' && was !== 'inside') state.before = { view: was, focus: state.focus, cut: state.cut, cutZ: state.cutZ, room: state.room };
  state.view = v;
  if (v === 'plan' && !oneTier()) state.focus = placeById[state.room]?.tier ?? (state.focus ? tiersOf(state.focus)[0].id : TIERS[0].id);
  if (v === 'angled' && state.focus && !oneTier()) state.focus = placeById[state.room]?.tier ?? tiersOf(state.focus)[0].id;
  if (v === 'outside') { state.focus = state.room = null; state.dome = true; }
  if (v === 'section' && was === 'inside') state.focus = null;
  if (v !== 'inside') state.cut = v === 'section' || (v === 'angled' && !state.focus);
  if (v === 'section' && state.room && !onCut(placeById[state.room])) state.room = null;
  if (narrow() && v !== 'inside') state.sheet = null;
  apply();
  frame();
}

/** Leave the inside view for what the user had before, cut included. */
function stepOut(keepRoom = true) {
  const b = state.before, r = placeById[state.room];
  Object.assign(state, { view: b.view, focus: b.focus, cut: b.cut, cutZ: b.cutZ });
  // another room was chosen inside, and the old view does not show it: open its tier
  if (r.id !== b.room && !(shownTiers().some(t => t.id === r.tier) && (openTop() || onCut(r)))) Object.assign(state, { view: 'angled', focus: r.tier, cut: false });
  if (!keepRoom) state.room = null;
  apply();
  frame();
}

/** A tier opens from above; a level of two tiers shows both in section; null is the whole house. */
function setFocus(id) {
  if (id && state.focus === id) id = null;
  state.focus = id;
  state.room = null;
  state.side = null;
  if (!id) { state.view = 'section'; state.cut = true; } else if (!isTier(id)) { state.view = 'section'; state.cut = true; } else {
    if (state.view !== 'plan') state.view = 'angled';
    state.cut = false;
  }
  if (narrow()) state.sheet = null;
  apply();
  frame();
}

function select(id, fromList = false) {
  const r = placeById[id];
  if (!r) return deselect();
  state.room = id;
  state.side = null;
  if (narrow()) state.sheet = null;
  if (!$('notice').querySelector('button')) $('notice').hidden = true;      // a passing remark has done its work
  if (state.view === 'outside') { state.view = 'section'; state.cut = true; }
  if (state.view !== 'inside') {
    const visible = shownTiers().some(t => t.id === r.tier);
    if (!visible) state.focus = state.view === 'section' && onCut(r) ? null : r.tier;
    if (openTop()) state.cut = false;
    else if (!onCut(r)) {                              // the cut does not pass through it: open its tier instead
      state.view = 'angled';
      state.focus = r.tier;
      state.cut = false;
    }
  }
  apply();
  frame();
  if (fromList && !narrow()) $('card-name').focus({ preventScroll: true });
}

function deselect() {
  if (!state.room) return;
  const back = $('card').contains(document.activeElement) && $(`room-${state.room}`);
  if (state.view === 'inside') stepOut(false); else { state.room = null; apply(); }
  if (back) (back.offsetParent ? back : picture.canvas).focus({ preventScroll: true });
}

function openSide(id) {
  if (id && state.view === 'inside') deselect();
  if (id) { state.room = null; state.sheet = null; }
  state.side = id;
  apply();
  if (rig.untouched) frame();
}

function stepRoom(by) {
  const i = ROOMS.findIndex(r => r.id === state.room);
  select(ROOMS[(Math.max(i, by < 0 ? 0 : -1) + by + ROOMS.length) % ROOMS.length].id);
}

function setSpread(x) {
  const before = pose();
  state.spread = x;
  TIERS.forEach((t, i) => { offsets[t.id] = (TIERS.length - 1 - i) * SPREAD * x; });
  applyScene();
  const after = pose();
  if (rig.untouched) frame(true);
  else rig.nudge(after.y - before.y, state.view === 'inside' ? 1 : after.r / before.r);
}

function setCutZ(z) {
  state.cutZ = z;
  state.cut = true;
  apply();
}

function reset() {
  Object.assign(state, { view: 'section', focus: null, room: null, hover: null, cut: true, cutZ: SECTION_Z, dome: true, origin: false, labels: true, side: null, sheet: null, query: '' });
  $('search').value = '';
  $('spread').value = 0;
  if (!$('notice').querySelector('button')) $('notice').hidden = true;
  rig.untouched = true;
  setSpread(0);
  apply();
  frame();
}

function setHover(id) {
  if (id === state.hover) return;
  state.hover = id;
  tintRooms();
  drawOutlines();
  dirty = relabel = true;
}

let quiet = 0;
let remark = null;                                     // writes the notice that stands now, again when the language changes
/** text: a function, so that the notice can be written again in the other language. */
function tell(text, sticky = false, undo = null) {
  const n = $('notice');
  if (!sticky && !n.hidden && n.querySelector('button')) return;      // a passing remark does not wipe what waits for an answer
  clearTimeout(quiet);
  remark = () => {
    n.replaceChildren(text());
    if (undo) n.append(el('button', { type: 'button', textContent: t('undo'), onclick: () => { n.hidden = true; undo(); } }));
    if (sticky) n.append(el('button', { type: 'button', textContent: t('close'), onclick: () => { n.hidden = true; load.undo = []; } }));
  };
  remark();
  if (!sticky) quiet = setTimeout(() => { n.hidden = true; }, 4500);
  n.hidden = false;
}

// ---------------------------------------------------------------- state to page

const press = (id, on) => $(id).setAttribute('aria-pressed', String(on));

function apply() {
  applyScene();
  for (const b of $('tabs').children) press(b.id, b.dataset.view === state.view);
  $('view-inside').classList.toggle('off', !state.room);
  drawTree(state);

  $('card').hidden = !state.room || (narrow() && !!state.sheet);
  if (state.room && $('card').dataset.room !== state.room) drawCard(state.room);
  $('card').dataset.room = state.room ?? '';
  $('card-inside').textContent = t(state.view === 'inside' ? 'stepOut' : 'stepIn');
  for (const id of ['people', 'credits']) $(id).hidden = state.side !== id || !!state.room;
  $('ui').classList.toggle('side', !!state.room || !!state.side);

  const inside = state.view === 'inside';
  press('sw-cut', state.cut);                          // inside it keeps showing what will come back
  $('sw-cut').setAttribute('aria-disabled', String(inside));
  $('cut').disabled = inside;
  $('cut').value = -state.cutZ;
  for (const b of $('cut-stops').children) { b.disabled = inside; b.setAttribute('aria-pressed', String(state.cut && Math.abs(Number(b.dataset.z) - state.cutZ) < 0.3)); }
  for (const [id, on] of [['sw-origin', state.origin], ['sw-labels', state.labels], ['sw-dome', state.dome], ['sw-bloom', state.bloom], ['sw-motion', state.motion]]) press(id, on);
  $('legend').hidden = !state.origin;
  $('stage').classList.toggle('origin', state.origin);
  $('rooms').classList.toggle('up', state.sheet === 'rooms');
  $('view').classList.toggle('up', state.sheet === 'view');
  for (const b of $('dock').children) b.setAttribute('aria-expanded', String(b.dataset.sheet === 'people' ? !$('people').hidden : b.dataset.sheet === state.sheet));
  $('debug').hidden = !state.debug;
  writeHash();
}

// ---------------------------------------------------------------- links

const isLang = id => id === 'ru' || id === 'en';
let linked = false;                                    // the link in the address has been read
function writeHash() {
  if (!linked) return;
  const want = state.room ?? (state.focus || ''), now = location.hash.slice(1);
  if (!want && isLang(now)) {                          // a link to a language stays as it is, and follows the switch
    if (now !== document.documentElement.lang) try { history.replaceState(null, '', `#${document.documentElement.lang}`); } catch { /* the frame forbids it */ }
    return;
  }
  if (decodeURIComponent(location.hash.slice(1)) === want || (!want && location.hash.startsWith('#debug'))) return;
  try { history.replaceState(null, '', want ? `#${want}` : location.pathname + location.search); } catch { try { location.hash = want; } catch { /* the frame forbids it */ } }
}

function readHash(first = false) {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* a broken link: show the start */ }
  if (isLang(id)) return;                              // index.html has seen to it
  if (id === 'debug' || id === 'debug-lit') {          // debug-lit adds stand-ins for lit pieces, when the page starts with it
    state.debug = true; if (first) load.standIn = id === 'debug-lit'; if (!first) apply();
    return;
  }
  if (id === (state.room ?? state.focus ?? '')) return;
  if (placeById[id]) select(id);
  else if (isTier(id) || LEVELS.some(l => l.id === id)) { state.focus = null; setFocus(id); } else if (!first) { deselect(); }
}

// ---------------------------------------------------------------- pointing at rooms

const ray = new THREE.Raycaster(), box = new THREE.Box3(), hit = new THREE.Vector3();

/** Rooms are found by their boxes from layout.js, as far as the cut leaves them. */
function placeAt(p) {
  if (!p || state.view === 'inside' || state.view === 'outside') return null;
  const c = cutting();
  ray.setFromCamera(new THREE.Vector2(p.x / width * 2 - 1, 1 - p.y / height * 2), picture.camera);
  const shown = new Set(shownTiers().map(t => t.id)), o = ray.ray.origin, d = ray.ray.direction;
  const list = places.filter(r => shown.has(r.tier));
  if (c && o.z > state.cutZ && d.z < 0) {              // through the face of the cut: whatever lies behind that very spot
    hit.copy(d).multiplyScalar((state.cutZ - o.z) / d.z).add(o);
    const slack = 0.6;
    for (const r of list) {
      const y = r.floorY + offsets[r.tier];
      if (r.z0 < state.cutZ && r.z1 >= state.cutZ && hit.x > r.x0 && hit.x < r.x1 && hit.y > y - slack && hit.y < y + r.h) return r.id;
    }
  }
  if (!openTop()) return null;                         // rock, slabs and ceilings hide the rest
  let best = null, near = Infinity;
  for (const r of list) {
    const y = r.floorY + offsets[r.tier], top = state.view === 'plan' ? Math.min(6, r.h) : r.h;
    const z1 = c ? Math.min(r.z1, state.cutZ) : r.z1;
    if (z1 <= r.z0) continue;
    box.min.set(r.x0, y, r.z0);
    box.max.set(r.x1, y + top, z1);
    if (ray.ray.intersectBox(box, hit)) { const s = hit.distanceToSquared(o); if (s < near) { near = s; best = r.id; } }
  }
  return best;
}

// ---------------------------------------------------------------- wiring

function wire() {
  for (const b of $('tabs').children) b.addEventListener('click', () => setView(b.dataset.view));
  $('cut').min = -(FOOT.z1 + ROCK); $('cut').max = -FOOT.z0; $('cut').step = 0.5;
  for (const [id, z] of [['frontRooms', FOOT.z1 - 0.5], ['middle', SECTION_Z], ['back', -18.5]]) {
    const b = el('button', { type: 'button', textContent: t(id), onclick: () => { setCutZ(z); if (rig.untouched) frame(); } });
    b.dataset.z = z;
    b.dataset.id = id;
    $('cut-stops').append(b);
  }
  $('cut').addEventListener('input', e => setCutZ(-Number(e.target.value)));
  $('sw-cut').addEventListener('click', () => {
    if (state.view === 'inside') return tell(() => t('cutRests'));
    state.cut = !state.cut;
    apply();
  });
  $('spread').addEventListener('input', e => setSpread(Number(e.target.value)));
  const flip = (id, key, then) => $(id).addEventListener('click', () => { state[key] = !state[key]; apply(); then?.(); });
  flip('sw-origin', 'origin', () => rig.untouched && frame());
  flip('sw-labels', 'labels');
  flip('sw-dome', 'dome');
  flip('sw-bloom', 'bloom', () => { picture.bloomOn = state.bloom; load.keep.bloom = true; });
  flip('sw-motion', 'motion');
  $('reset').addEventListener('click', reset);

  $('card-close').addEventListener('click', deselect);
  $('card-prev').addEventListener('click', () => stepRoom(-1));
  $('card-next').addEventListener('click', () => stepRoom(1));
  $('card-inside').addEventListener('click', () => {
    if (state.view !== 'inside') return setView('inside');
    stepOut();
  });
  for (const id of ['people', 'credits']) {
    $(`open-${id}`).addEventListener('click', () => { openSide(state.side === id ? null : id); if (state.side) $(`${id}-close`).focus({ preventScroll: true }); });
    $(`${id}-close`).addEventListener('click', () => openSide(null));
  }
  for (const b of $('dock').children) {
    b.addEventListener('click', () => {
      const s = b.dataset.sheet;
      if (s === 'people') return openSide(state.side === 'people' ? null : 'people');
      state.sheet = state.sheet === s ? null : s;
      state.side = null;
      apply();
      if (rig.untouched) frame();
    });
  }
  $('search').addEventListener('input', e => { state.query = e.target.value; drawTree(state); });
  $('search').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const b = firstHit(); if (b) { e.preventDefault(); b.click(); } }
    if (e.key === 'Escape' && state.query) { e.stopPropagation(); e.target.value = state.query = ''; drawTree(state); }
  });
  addEventListener('hashchange', () => readHash());
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input')) return;
    if (e.key === 'Escape') {
      if (state.sheet) { state.sheet = null; apply(); } else if (state.side) openSide(null); else if (state.room) deselect(); else if (state.focus) setFocus(null);
    } else if (/^[0-4]$/.test(e.key)) { const ts = tiersOf(`L${e.key}`); setFocus(ts.length === 1 ? ts[0].id : `L${e.key}`); }
  });
}

// ---------------------------------------------------------------- drawing

// When frames run late for seconds on end, bloom goes first, then the number of pixels, then the rate of the
// moving parts. The page says so each time, and what the user undoes is not taken away again.
const SLOW = 36, PATIENCE = 5000;                      // ms per frame; ms of slow frames, good ones count against them
const load = { sum: 0, n: 0, ms: 0, late: 0, step: 1 / 30, keep: {}, undo: [], note: '' };

function ease(ms) {
  if (loading || document.hidden || ms > 700) { load.late = 0; return; }      // not seen, or not a frame rate at all
  load.sum += ms;
  if (++load.n >= 45) { load.ms = load.sum / load.n; load.sum = load.n = 0; }
  load.late = ms > SLOW ? load.late + Math.min(ms, 250) : Math.max(0, load.late - ms * 2);
  if (load.late > PATIENCE) { load.late = 0; drop(); }
}

function drop() {
  const keep = load.keep;
  if (state.bloom && !keep.bloom) {
    state.bloom = picture.bloomOn = false;
    load.undo.push(['glowOff', () => { state.bloom = picture.bloomOn = keep.bloom = true; }]);
  } else if (picture.ratio > 0.8 && !keep.ratio) {
    const was = picture.ratio;
    picture.setRatio(Math.max(0.75, was * 0.7));
    if (!load.undo.some(u => u[0] === 'lessSharp')) load.undo.push(['lessSharp', () => { keep.ratio = true; picture.setRatio(was); }]);
  } else if (load.step < 1 / 20 && !keep.step) {
    load.step = 1 / 15;
    load.undo.push(['lessSmooth', () => { keep.step = true; load.step = 1 / 30; }]);
  } else return;
  load.note = load.undo.map(u => u[0]).join(' and ');
  apply();
  const why = load.undo.map(u => u[0]);
  tell(() => t('slow', why.map(id => t(id))), true, () => { for (const u of load.undo) u[1](); load.undo = []; load.note = ''; load.late = 0; apply(); });
}

/** Tiers whose moving parts were in the last picture. */
function movingInView() {
  const seen = new Set();
  for (const c of model.chunks) if (c.moving && c.mesh.visible && model.groups[c.home].visible) seen.add(c.home);
  return seen;
}

let last = 0, clock = 0, drew = false, pointer = null, cpu = 0, frames = 0;
function tick(now) {
  requestAnimationFrame(tick);
  // a hitch only stretches a movement; a page that is hardly drawn (hidden, but not told so) still arrives on time
  const gap = Math.max(0, now - last), dt = Math.min(0.1, gap / 1000), real = gap > 500 ? gap / 1000 : dt;
  last = now;
  if (rig.step(real)) dirty = relabel = true;
  if (pointer && !rig.flight) { const id = placeAt(pointer.p); setHover(id); picture.canvas.classList.toggle('over', !!id); pointer = null; }

  for (const id in model.show) {                       // tiers fade as a fine dither
    const s = model.show[id], to = fades[id] ?? 1;
    if (s.value !== to) { s.value = still.matches ? to : to > s.value ? Math.min(to, s.value + real * 3.5) : Math.max(to, s.value - real * 3.5); dirty = true; }
    model.groups[id].visible = s.value > 0;
  }
  clock += dt;
  if (state.motion && !shut && model.mixers.length && clock >= (dirty ? 0 : load.step - 0.004)) {
    const seen = movingInView();
    if (seen.size) { for (const m of model.mixers) if (seen.has(m.home)) m.mixer.update(clock); dirty = true; }
    clock = 0;
  }
  if (!dirty) { drew = false; return; }
  if (drew) ease(gap); else load.n = load.sum = 0;
  drew = true;
  dirty = false;
  draw();
}

const planes = new THREE.Frustum(), pv = new THREE.Matrix4();

/**
 * From inside a tier one sees the others only through the holes in the floors. Follows the lines of sight from the
 * eye through them, floor by floor, and returns a test: can this box on that tier be seen at all?
 */
function sightLines() {
  if (state.view !== 'inside') return null;
  const eye = picture.camera.position, here = TIERS.findIndex(t => t.id === placeById[state.room].tier), seen = {};
  const scale = (r, k) => ({ x0: eye.x + (r.x0 - eye.x) * k, x1: eye.x + (r.x1 - eye.x) * k, z0: eye.z + (r.z0 - eye.z) * k, z1: eye.z + (r.z1 - eye.z) * k });
  for (const down of [true, false]) {
    let beams = null;                                  // [{ rectangle, y where it lies }]
    for (let i = here; down ? i < TIERS.length - 1 : i > 0; i += down ? 1 : -1) {
      const pierced = down ? TIERS[i] : TIERS[i - 1], next = down ? TIERS[i + 1] : TIERS[i - 1];
      const y = (down ? pierced.floorY : pierced.slabBottom) + offsets[pierced.id];
      const holes = VOIDS.filter(v => v.tiers.includes(pierced.id)), out = [];
      if ((y - eye.y) * (down ? -1 : 1) < 0.05) return null;                 // the eye is in the slab: test nothing
      for (const v of holes) {
        for (const b of beams ?? [null]) {
          const r = b ? scale(b, (y - eye.y) / (b.y - eye.y)) : v;
          const c = { x0: Math.max(r.x0, v.x0), x1: Math.min(r.x1, v.x1), z0: Math.max(r.z0, v.z0), z1: Math.min(r.z1, v.z1), y };
          if (c.x0 < c.x1 && c.z0 < c.z1) out.push(c);
        }
      }
      beams = out;
      const far = (down ? next.slabBottom : next.ceilY + 6) + offsets[next.id];
      seen[next.id] = beams.map(b => { const e = scale(b, (far - eye.y) / (b.y - eye.y)); return { x0: Math.min(b.x0, e.x0), x1: Math.max(b.x1, e.x1), z0: Math.min(b.z0, e.z0), z1: Math.max(b.z1, e.z1) }; });
    }
  }
  seen.exterior = here === 0 ? null : seen.T0.length ? null : [];          // null: no limit
  seen.atrium = seen[TIERS[here].id] = null;
  return (id, b) => !seen[id] || seen[id].some(r => b.min.x < r.x1 && b.max.x > r.x0 && b.min.z < r.z1 && b.max.z > r.z0);
}

function draw() {
  const t0 = performance.now();
  picture.setDepth(depthBox());
  planes.setFromProjectionMatrix(pv.multiplyMatrices(picture.camera.projectionMatrix, picture.camera.matrixWorldInverse));
  cull(model, planes, offsets, load.everything ? null : sightLines());
  picture.render();
  if (relabel) {
    const whole = !state.focus && (state.view === 'section');
    labels.draw(picture.camera, width, height, {
      on: state.labels && state.view !== 'inside' && state.view !== 'outside', chosen: state.view === 'inside' ? null : state.room, hovered: state.view === 'inside' ? null : state.hover,
      shown: new Set(shownTiers().map(t => t.id)), offsets, cutZ: cutting() ? state.cutZ : null, open: openTop(), numerals: state.labels && whole && !narrow(), bay: bayOpen() ? BAY : null,
    });
    relabel = false;
  }
  cpu = performance.now() - t0;
  if (state.debug && frames++ % 6 === 0) debug();
}

const sum = new THREE.Box3();
/** What limits the near plane. Parts still fading out count too. */
function depthBox() {
  const fading = Object.values(model.show).some(s => s.value > 0 && s.value < 1);
  return fading ? sum.set(new THREE.Vector3(FOOT.x0 - 80, BOTTOM - 10, FOOT.z0 - 80), new THREE.Vector3(FOOT.x1 + 80, 60 + offsets.T0, FOOT.z1 + 80)) : sceneBox;
}

function debug() {
  const i = picture.info, k = model.stats;
  $('debug').textContent = [
    `frame ${load.ms ? load.ms.toFixed(1) : '-'} ms (mean of 45), script ${cpu.toFixed(1)} ms`,
    `${i.calls} draw calls, ${(i.triangles / 1e3).toFixed(0)} k triangles`,
    `${width} x ${height} at ${picture.ratio.toFixed(2)}, bloom ${state.bloom ? 'on' : 'off'}${load.note ? ` (${load.note})` : ''}`,
    `loaded in ${(model.took / 1000).toFixed(2)} s, surface detail ${model.detail ? 'on' : 'none'}`,
    `nodes ${k.nodes}: ${Object.entries(k.kinds).map(([a, b]) => `${a} ${b}`).join(', ')}`,
    `parts: ${Object.entries(model.loaded).map(([a, b]) => `${a} ${b}`).join(', ')}`,
    `people placed: ${k.people}`,
    `lit pieces: ${k.lit}, ${(k.litTriangles / 1e3).toFixed(0)} k triangles`,
    Object.keys(k.unknown).length ? `not understood: ${JSON.stringify(k.unknown)}` : 'every extra understood',
    picture.gpu(),
  ].join('\n');
}

function resize() {
  width = Math.max(1, $('stage').clientWidth);
  height = Math.max(1, $('stage').clientHeight);
  picture.resize(width, height);
  rig.resize(width, height);
  document.documentElement.style.setProperty('--bar', `${narrow() ? 110 : $('view').offsetHeight}px`);
  if (rig.untouched) frame(true); else { const i = freeArea(); Object.assign(rig.goal, { ox: (i.r - i.l) / 2, oy: (i.b - i.t) / 2 }); }
  apply();
}

// ---------------------------------------------------------------- start

const pause = ms => new Promise(ok => setTimeout(ok, ms));
let shut = true;                                       // the loading screen covers the page
const SHORTEST = 1200;                                 // ms from the start of the page: a quick load shows the screen properly instead of a flicker

/** Take the loading screen away. bad: a function that says what went wrong; it is read on the screen first and then stays on the page. */
async function open(bad = null, hold = 0) {
  if (!shut) { if (bad) tell(bad, true); return; }
  if (bad) load.lost = bad;
  shut = false;
  if (bad) { $('load-text').hidden = true; $('load-bad').textContent = bad(); $('load-bad').hidden = false; }
  await pause(Math.max(hold, SHORTEST - performance.now()));
  $('stage').inert = $('ui').inert = false;
  if (bad) tell(bad, true);
  $('loading').classList.add('gone');
  await pause(620);
  $('loading').remove();
}
const fail = id => open(() => t(id), 3500);

/** index.html asks for the font list. The letters of a language are fetched when they are first wanted; then the names are measured again. */
const letters = new Promise(ok => { const l = $('letters'); if (!l || l.sheet) ok(); else l.addEventListener('load', ok); });
function measureNames() {
  const sample = russian() ? 'Дом Ab' : 'Ab', fonts = ['16px "Alegreya Sans"', '500 16px "Alegreya Sans"', russian() ? '16px Forum' : '16px Marcellus'];
  for (const f of fonts) letters.then(() => document.fonts.load(f, sample)).then(() => { labels.measure(); resize(); }).catch(() => { /* the next font in the list does */ });
}

const buildList = () => buildTree({ focus: setFocus, select, hover: setHover });
/** Every text that neither apply() nor a click writes. */
function writeTexts() {
  translatePage();
  buildList();
  buildPeople();
  buildCredits();
  $('legend-picture').textContent = t('legendPicture', ROOMS.filter(r => r.origin === 'picture').length);
  $('legend-added').textContent = t('legendAdded', ROOMS.filter(r => r.origin === 'added').length);
  $('hint').textContent = t(matchMedia('(pointer: coarse)').matches ? 'hintTouch' : 'hintMouse');
  picture?.canvas.setAttribute('aria-label', t('canvas'));
  for (const b of $('cut-stops').children) b.textContent = t(b.dataset.id);
}

/** The other language: every text is written again in place; the model, the view and what is open stay. */
function relang() {
  const seat = document.activeElement?.id, list = $('tree').scrollTop, card = $('card').scrollTop;
  writeTexts();
  delete $('card').dataset.room;
  if (!$('notice').hidden) remark?.();
  if (shut) { load.write?.(); if (load.lost) $('load-bad').textContent = load.lost(); }
  if (linked) { labels.rename(); resize(); measureNames(); } else drawTree(state);
  $('tree').scrollTop = list;
  $('card').scrollTop = card;
  if (seat && document.activeElement?.id !== seat) $(seat)?.focus({ preventScroll: true });
}

async function start() {
  $('load-slow').remove();
  writeTexts();
  onLang(relang);

  const began = performance.now();
  try {
    picture = new Picture($('stage'));
  } catch (e) {
    console.error(e);
    drawTree(state);
    return fail('noWebgl');
  }
  const canvas = picture.canvas;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', t('canvas'));
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); tell(() => t('lost'), true); });

  model = createModel();
  model.took = 0;
  picture.scene.add(model.root);
  outline = makeOutline('#d9a441', 1);
  ghost = makeOutline('#f2e2c4', 0.7);
  labels = new Labels($('stage'), id => { const ts = tiersOf(id); setFocus(ts.length === 1 ? ts[0].id : id); });
  rig = new Rig(picture.camera, canvas, {
    bounds: () => sceneBox,
    onUser: () => $('hint').classList.add('gone'),
    onTap: p => { const id = placeAt(p); if (id) select(id); else if (state.view !== 'inside') { if (state.sheet) { state.sheet = null; apply(); } else deselect(); } },
    onHover: p => { pointer = { p }; },
  });
  wire();
  measureNames();
  new ResizeObserver(resize).observe($('stage'));
  resize();
  linked = true;
  readHash(true);
  frame(true);
  requestAnimationFrame(tick);

  /** Finish every movement and draw at once, for tests in a page that is not on screen. Returns milliseconds with the GPU's share. */
  const settle = () => {
    if (rig.flight) rig.flight.t = 1;
    for (let i = 0; i < 60; i++) rig.step(0.1);
    for (const id in model.show) { model.show[id].value = fades[id]; model.groups[id].visible = fades[id] > 0; }
    dirty = relabel = true;
    const t = performance.now(), gl = picture.renderer.getContext();
    draw();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return performance.now() - t;
  };
  window.estate = { settle, state, model, picture, rig, load, select, setView, setFocus, setSpread, setCutZ, placeAt, ease, freeArea };       // for the console
  const detail = loadSurfaceDetail(model, picture.renderer.capabilities.getMaxAnisotropy()).then(() => { dirty = true; });

  // the parts, each with its own mark on the progress line; what has arrived is drawn at once
  const marks = Object.fromEntries(PARTS.map(p => [p.id, el('i')])), had = {};
  $('load-bar').append(...Object.values(marks));
  const line = $('load-text'), lost = $('load-bad');
  let last = performance.now();                        // when something last arrived
  const watch = setInterval(() => { if (performance.now() - last > 30000) { clearInterval(watch); open(() => t('stalled'), 2500); } }, 1000);
  const bad = [], missing = [], names = ps => ps.map(p => say(p.tier ? 'tiers' : 'parts', p));
  let done = 0, all = 0;
  const progress = () => {
    const mb = x => (x / 1e6).toFixed(0), got = Object.values(had).reduce((s, x) => s + x, 0);
    line.textContent = t('progress', done, PARTS.length, mb(got), all >= got && mb(all));
  };
  load.write = progress;
  progress();
  await loadAll(model, ({ part, state: s, got, total, error }) => {
    if (s === 'size') { all = total; return progress(); }
    last = performance.now();
    if (s === 'loading') { had[part.id] = got; marks[part.id].style.setProperty('--k', total ? Math.min(1, got / total) : 0.5); return progress(); }
    done++;
    marks[part.id].className = s === 'failed' || s === 'missing' ? 'bad' : 'done';
    if (s === 'failed') { bad.push(part); console.error(`${part.file} left out: ${error?.message ?? 'unknown error'}`); }
    if (s === 'missing') { missing.push(part); if (!part.people || model.stats.people + Object.keys(model.stats.left).length) console.warn(`${part.file} is not there`); }
    if (shut && (s === 'failed' || (s === 'missing' && !part.people))) { load.lost = () => t('notLoaded', names([...bad, ...missing.filter(p => !p.people)])); lost.textContent = load.lost(); lost.hidden = false; }
    progress();
    for (const m of model.mixers) m.mixer.update(0);
    applyScene();
    if (part.id === 'exterior' && rig.untouched) frame();
    load.first ??= s === 'done' ? performance.now() - began : undefined;
  });
  if (load.standIn) (await import('./viewer/stand-in.js')).addStandIns(model);
  model.took = performance.now() - began;
  clearInterval(watch);
  const gone = missing.filter(p => !p.people || Object.keys(model.stats.left).length);
  await Promise.race([detail, pause(1500)]);           // the grain of the surfaces, so that it does not jump in later
  dirty = true;
  await Promise.race([new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))), pause(500)]);      // the whole model has been drawn once
  if (!PARTS.some(p => p.tier && ['done', 'empty'].includes(model.loaded[p.id]))) await open(() => t('allMissing'), 3500);
  else if (bad.length || gone.length) await open(() => t('leftOut', names([...bad, ...gone])), 2000);
  else await open();
  await detail;
  loading = false;
  dirty = true;
}

start().catch(e => { console.error(e); fail('broken'); });
