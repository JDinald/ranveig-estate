// model.js: loads the parts and turns them into few draw calls.
// Per tier and kind of material everything is merged into one chunk, except big
// meshes that are repeated often (instanced) and moving ones. Inside a chunk the
// pieces are sorted by room, so that cull() can leave out rooms nobody can see.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TIERS } from '../layout.js';
import { LIT, PARTS, SURFACES, TEXTURE_LIST, interpret, placed, readSurfaces } from './contract.js';
import { material, placeIndex, learnPbr, loadDetail } from './materials.js';

export function createModel() {
  const root = new THREE.Group();
  const groups = {}, show = {};
  for (const id of [...TIERS.map(t => t.id), 'atrium', 'exterior']) {
    groups[id] = new THREE.Group();
    groups[id].name = id;
    show[id] = { value: 1 };
    root.add(groups[id]);
  }
  return { root, groups, show, chunks: [], mixers: [], loaded: {}, people: null, waiting: [], stats: { nodes: 0, people: 0, left: {}, lit: 0, litTriangles: 0, unknown: {}, kinds: {} }, detail: false };
}

// ---------------------------------------------------------------- loading

const wait = ms => new Promise(r => setTimeout(r, ms));

const SILENT = 15000;                                  // ms without a byte: the line is dead, and a new try is better than waiting

async function download(url, onProgress) {
  const stop = new AbortController();
  let timer;
  const heard = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('nothing came for 15 seconds')), SILENT); };
  heard();
  try { return await read(url, onProgress, stop.signal, heard); } finally { clearTimeout(timer); }
}

async function read(url, onProgress, signal, heard) {
  const res = await fetch(url, { cache: 'no-cache', signal });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body?.getReader) return res.arrayBuffer();
  const reader = res.body.getReader(), pieces = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    heard();
    pieces.push(value);
    got += value.length;
    onProgress(got, total);
  }
  const all = new Uint8Array(got);
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  return all.buffer;
}

/** Sizes of all parts, to say how much there is to load. 0 when the server does not tell or packs the files. */
async function sizes() {
  const list = await Promise.all(PARTS.map(async p => {
    try {
      const r = await fetch(p.file, { method: 'HEAD', cache: 'no-cache' });
      if (r.status === 404 || r.status === 403) return 0;
      return r.ok && !r.headers.get('content-encoding') && Number(r.headers.get('content-length')) || NaN;
    } catch { return NaN; }
  }));
  const sum = list.reduce((s, x) => s + x, 0);
  return Number.isFinite(sum) ? sum : 0;
}

/**
 * Loads every part. Whoever stands in a tier appears when people.glb is there. on(event) is called with
 *   { part, state: 'loading', got, total } while bytes arrive, { state: 'size', total } once for all of them,
 *   { { part, state: 'done' | 'empty' | 'missing' | 'failed', error }
 */
export async function loadAll(model, on) {
  const loader = new GLTFLoader(), queue = [...PARTS];
  sizes().then(total => on({ state: 'size', total }));
  let go;                                              // the first part has the line to itself, then two run side by side
  async function worker() {
    for (let part; (part = queue.shift());) {
      let error = null, state = 'failed';
      for (let attempt = 0; attempt < 3; attempt++) {  // a file can be half written while the models are rebuilt
        if (attempt) await wait(1200 * attempt);
        try {
          const buf = await download(part.file, (got, total) => on({ part, state: 'loading', got, total }));
          if (buf === null) { state = 'missing'; break; }
          if (buf.byteLength === 0) throw new Error('the file is empty');
          const gltf = await loader.parseAsync(buf, '');
          state = (part.people ? addPeople(model, gltf) : addPart(model, part.id, gltf)) ? 'done' : 'empty';
          break;
        } catch (e) { error = e; }
      }
      model.loaded[part.id] = state;
      if (part.people && !model.people) addPeople(model, null);
      on({ part, state, error });
      go();
      await wait(0);                                   // let the page draw what has arrived
    }
  }
  const first = worker(), second = new Promise(ok => { go = ok; }).then(worker);
  await Promise.all([first, second]);
  const left = Object.entries(model.stats.left);
  if (left.length) console.warn(`People left out, because people.glb does not hold them: ${left.map(([name, n]) => `${name} (${n})`).join(', ')}`);
}

export async function loadSurfaceDetail(model, anisotropy) {
  try {
    const res = await fetch(TEXTURE_LIST, { cache: 'no-cache' });
    if (!res.ok) return false;
    return (model.detail = await loadDetail(readSurfaces(await res.json()), anisotropy));
  } catch (e) {
    console.info('Surface detail left out:', e.message);
    return false;
  }
}

// ---------------------------------------------------------------- from nodes to chunks

export function addPart(model, part, gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const items = [], movers = [], stands = [];
  (function walk(o, moving) {
    const { name, ...extras } = o.userData;            // GLTFLoader leaves a node's own name there
    const what = interpret(extras);
    if (what) {
      model.stats.nodes++;
      model.stats.kinds[what.kind] = (model.stats.kinds[what.kind] ?? 0) + 1;
      for (const u of what.unknown) model.stats.unknown[u] = (model.stats.unknown[u] ?? 0) + 1;
    }
    if (what?.kind === 'anim' && !moving) movers.push(o);
    if (what?.kind === 'figure') stands.push({ m: o.matrixWorld.clone(), what });
    const inside = moving || what?.kind === 'anim';
    if (o.isMesh) {
      if (what?.draw) {
        if (what.mat) learnPbr(what.mat, o.material);
        o.userData.what = what;
        if (what.lit) {
          if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
          model.stats.lit++;
          model.stats.litTriangles += o.geometry.index.count / 3;
        }
        if (!inside) items.push({ o, m: o.matrixWorld, what });
      } else o.visible = false;
    }
    for (const c of o.children) walk(c, inside);
  })(scene, false);
  if (!items.length && !movers.length && !stands.length) return false;

  for (const s of stands) s.home = homeOf(part, s.what);
  if (model.people) placePeople(model, stands); else model.waiting.push(...stands);
  const home = what => homeOf(part, what);

  const uses = new Map();
  for (const { o } of items) uses.set(o.geometry, (uses.get(o.geometry) ?? 0) + 1);

  const merge = new Map(), inst = new Map();
  for (const it of items) {
    const { o, what } = it, h = home(what), g = o.geometry, n = uses.get(g);
    const base = [h, what.draw, what.back, what.mat, what.draw === 'pbr' ? what.glow : '', what.lit, carriesTint(what)].join('|');
    const many = n > 1 && n * g.attributes.position.count > MANY, flip = it.m.determinant() < 0;
    const [map, key] = many ? [inst, `${base}|${flip}|${g.uuid}`] : [merge, base];
    if (!map.has(key)) map.set(key, { h, what, flip, list: [] });
    map.get(key).list.push(it);
  }
  for (const { h, what, list } of merge.values()) putMerged(model, h, what, list);
  for (const { h, what, flip, list } of inst.values()) putInstances(model, list[0].o.geometry, h, what, flip, list);

  // moving parts keep their nodes; each mesh becomes a set of one, so that it runs on the same shader
  if (movers.length) {
    const holders = {};
    for (const m of movers) {
      const h = home(interpret(m.userData));
      const holder = holders[h] ??= new THREE.Group();
      holder.add(m);
      m.updateMatrixWorld(true);
      const meshes = [];
      m.traverse(o => { if (o.isMesh && o.userData.what) meshes.push(o); });
      for (const o of meshes) {
        const what = o.userData.what;
        const where = new THREE.Box3().setFromObject(o).expandByScalar(1);
        o.updateMatrix();                              // its own place goes into the instance: surface detail is measured in metres after that
        const one = new THREE.InstancedMesh(shareGeometry(o.geometry, o.matrix.determinant() < 0, [{ o, what }]), matFor(model, h, what, true, true), 1);
        one.setMatrixAt(0, o.matrix);
        one.renderOrder = what.mat === 'glass' ? 5 : 0;
        one.frustumCulled = !isWhole(h);
        while (o.children.length) { const c = o.children[0]; c.applyMatrix4(o.matrix); one.add(c); }
        o.parent.add(one);
        o.removeFromParent();
        const cell = { room: what.room, ceiling: what.ceiling, box: where, on: true };
        model.chunks.push({ mesh: one, home: h, moving: true, cells: [cell] });
      }
    }
    for (const [h, holder] of Object.entries(holders)) {
      model.groups[h].add(holder);
      const mixer = new THREE.AnimationMixer(holder);
      for (const clip of gltf.animations) {
        const node = clip.tracks[0]?.name.split('.')[0];
        if (node && holder.getObjectByName(node)) mixer.clipAction(clip).play();
      }
      model.mixers.push({ home: h, mixer });
    }
  }
  return true;
}

/** The tier a thing belongs to; what has none runs through the whole house. */
const homeOf = (part, what) => (part === 'exterior' ? 'exterior' : what.tier || part);
const isWhole = h => h === 'atrium' || h === 'exterior';
const matFor = (model, h, what, tinted, many = false) => material(model.show[h], h, { ...what, tinted, whole: isWhole(h), many });

/** A shared mesh that would take more vertices than this if every copy were written out stays instanced; the rest is merged. */
const MANY = 10000;

/**
 * Every chunk is one draw call and knows its cells: what belongs to one room (and to its ceiling or not).
 * cull() decides cell by cell. cell: { room, ceiling, box, on, start, count }, start and count in indices or in instances.
 */
function put(model, mesh, h, what, cells) {
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;                          // cull() does it
  mesh.renderOrder = what.mat === 'glass' ? 5 : 0;
  model.groups[h].add(mesh);
  const chunk = { mesh, home: h, cells, set: '' };
  model.chunks.push(chunk);
  return chunk;
}

const cellKey = w => `${w.room ?? ''}|${w.ceiling}|${w.rock}`;
const byCell = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function putMerged(model, h, what, list) {
  const { g, cells } = mergeGeometry(list, what);
  const mesh = new THREE.Mesh(g, matFor(model, h, what, carriesTint(what)));
  // three (0.160) draws an object with this mark as a list of index ranges in one call. Only the ranges are used here,
  // no matrices; three's own patched material would ask for them, so glass is drawn whole.
  if (what.draw !== 'pbr') Object.assign(mesh, { isBatchedMesh: true, _multiDrawStarts: new Int32Array(cells.length), _multiDrawCounts: new Int32Array(cells.length), _multiDrawCount: 0, _matricesTexture: null });
  put(model, mesh, h, what, cells);
}

/** list: [{ m, what }], one per instance. */
function putInstances(model, geometry, h, what, flip, list) {
  for (const it of list) it.key = cellKey(it.what);
  list.sort(byCell);
  const mesh = new THREE.InstancedMesh(shareGeometry(geometry, flip, list), matFor(model, h, what, true, true), list.length);
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const cells = [], b = new THREE.Box3();
  let key = null;
  list.forEach(({ m, key: k, what: w }, i) => {
    mesh.setMatrixAt(i, m);
    if (k !== key) { cells.push({ room: w.room, ceiling: w.ceiling, box: new THREE.Box3(), on: true, start: i, count: 0 }); key = k; }
    const c = cells[cells.length - 1];
    c.count++;
    c.box.union(b.copy(geometry.boundingBox).applyMatrix4(m));
  });
  const chunk = put(model, mesh, h, what, cells), of = [mesh.instanceMatrix, mesh.geometry.attributes.aTint, mesh.geometry.attributes.aInfo];
  chunk.all = of.map(a => ({ a, src: a.array.slice() }));
}

/**
 * Leaves out what cannot be seen. planes: THREE.Frustum of the camera. region(tier, box): false when no line of sight
 * leads there (from inside a room, to other tiers). Merged pieces are picked by index range; the copies of
 * an instanced mesh are packed anew only when the rooms change, not while the camera merely turns.
 */
export function cull(model, planes, offsets, region) {
  const b = new THREE.Box3();
  for (const c of model.chunks) {
    const { mesh, home, cells } = c;
    if (!model.groups[home].visible) continue;         // three does not go there
    const dy = offsets[home] ?? 0, whole = isWhole(home);      // the spread stretches these in the shader
    const inView = cell => {
      if (whole) return true;
      b.copy(cell.box); b.min.y += dy; b.max.y += dy;
      return planes.intersectsBox(b);
    };
    const may = cell => cell.on && (!region || region(home, cell.box));
    if (mesh.isBatchedMesh) {
      let n = 0, end = -1;
      for (const cell of cells) {
        if (!may(cell) || !inView(cell)) continue;
        if (cell.start === end) mesh._multiDrawCounts[n - 1] += cell.count;    // neighbours in one go
        else { mesh._multiDrawStarts[n] = cell.start * 4; mesh._multiDrawCounts[n++] = cell.count; }
        end = cell.start + cell.count;
      }
      mesh._multiDrawCount = n;
      mesh.visible = n > 0;
    } else if (c.all) {
      let set = '', seen = false;
      for (const cell of cells) { const on = may(cell); set += on ? 1 : 0; seen ||= on && inView(cell); }
      mesh.visible = seen;
      if (seen && set !== c.set) {
        c.set = set;
        let n = 0;
        cells.forEach((cell, i) => {
          if (set[i] === '0') return;
          for (const { a, src } of c.all) a.array.set(src.subarray(cell.start * a.itemSize, (cell.start + cell.count) * a.itemSize), n * a.itemSize);
          n += cell.count;
        });
        for (const { a } of c.all) a.needsUpdate = true;
        mesh.count = n;
      }
    } else mesh.visible = cells.some(cell => may(cell) && inView(cell));
  }
}

// ---------------------------------------------------------------- people

/** Takes people.glb (null: there is none) and lets everybody appear who is waiting for it. */
export function addPeople(model, gltf) {
  const nodes = {};
  gltf?.scene.updateMatrixWorld(true);
  gltf?.scene.traverse(o => {
    const { name, ...extras } = o.userData, what = interpret(extras);
    if (!what) return;
    for (const u of what.unknown) model.stats.unknown[u] = (model.stats.unknown[u] ?? 0) + 1;
    if (!o.isMesh || !what.draw || !what.figure) return;
    if (what.mat) learnPbr(what.mat, o.material);
    if (what.lit && !o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    (nodes[what.figure] ??= []).push({ o, what });
  });
  model.people = new Map(Object.entries(nodes).map(([name, list]) => [name, bodies(list)]));
  placePeople(model, model.waiting.splice(0));
  return model.people.size > 0;
}

/**
 * The meshes of one person as few as possible: the lit ones differ only in their surface class, so they
 * become one mesh with the class at each vertex. Lamps and glass stay as they are.
 */
function bodies(list) {
  const out = [], lit = new Map();
  for (const n of list) {
    if (!n.what.lit) out.push({ g: n.o.geometry, m: n.o.matrixWorld, what: n.what });
    else { if (!lit.has(n.what.back)) lit.set(n.what.back, []); lit.get(n.what.back).push(n); }
  }
  for (const l of lit.values()) out.push(joinBody(l));
  return out;
}

function placePeople(model, stands) {
  const groups = new Map();
  for (const { m, what: at, home: h } of stands) {
    const body = model.people.get(at.figure);
    if (!body) { model.stats.left[at.figure] = (model.stats.left[at.figure] ?? 0) + 1; continue; }
    model.stats.people++;
    const flip = m.determinant() < 0;
    body.forEach((b, i) => {
      const what = placed(b.what, at), key = [h, flip, at.figure, i].join('|');
      if (!groups.has(key)) groups.set(key, { h, b, what, flip, list: [] });
      groups.get(key).list.push({ m: new THREE.Matrix4().multiplyMatrices(m, b.m), what });
      if (what.lit) { model.stats.lit++; model.stats.litTriangles += b.g.index.count / 3; }
    });
  }
  for (const { h, b, what, flip, list } of groups.values()) putInstances(model, b.g, h, what, flip, list);
}

/** Joins the lit meshes of a person in one box of 16-bit steps, which keeps a vertex at 24 bytes. */
function joinBody(list) {
  const box = new THREE.Box3(), size = new THREE.Vector3();
  let nv = 0, ni = 0;
  for (const { o } of list) {
    box.union(new THREE.Box3().setFromBufferAttribute(o.geometry.attributes.position).applyMatrix4(o.matrixWorld));
    nv += o.geometry.attributes.position.count; ni += o.geometry.index.count;
  }
  box.getSize(size).max(new THREE.Vector3(1e-4, 1e-4, 1e-4));
  const pos = new Uint16Array(nv * 4), col = new Uint16Array(nv * 4), nor = new Int8Array(nv * 4), own = new Uint8Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let a = 0, b = 0;
  for (const { o, what: w } of list) {
    const { position: P, color: C, normal: M } = o.geometry.attributes, I = o.geometry.index, flip = o.matrixWorld.determinant() < 0;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      const k = (a + i) * 4;
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).sub(box.min).divide(size).multiplyScalar(65535).round();
      pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      v.fromBufferAttribute(M, i).applyMatrix3(nm).normalize().multiplyScalar(127).round();
      nor[k] = v.x; nor[k + 1] = v.y; nor[k + 2] = v.z;
      col[k] = C.getX(i) * 65535 + 0.5; col[k + 1] = C.getY(i) * 65535 + 0.5; col[k + 2] = C.getZ(i) * 65535 + 0.5;
      col[k + 3] = (C.itemSize > 3 ? C.getW(i) : bareGloss(w)) * 65535 + 0.5;
      own[k] = w.surface;
    }
    for (let i = 0; i < I.count; i += 3) {
      idx[b + i] = a + I.getX(i);
      idx[b + i + 1] = a + I.getX(flip ? i + 2 : i + 1);
      idx[b + i + 2] = a + I.getX(flip ? i + 1 : i + 2);
    }
    a += P.count; b += I.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(pos, 4), 3, 0, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nor, 4), 3, 0, true));
  g.setAttribute('aSurface', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(own, 4), 1, 0, false));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return { g, m: new THREE.Matrix4().makeScale(size.x, size.y, size.z).setPosition(box.min), what: { ...list[0].what, own: true } };
}

// ---------------------------------------------------------------- geometry

/** Gloss of a lit piece whose paint came without alpha. */
const bareGloss = w => (w.lit && SURFACES[w.surface] === 'metal' ? LIT.metalGloss : 0);

/** Unlit shells have their light in the paint; everything else brings a tint, or for a glow its strength, along. */
const carriesTint = w => w.kind === 'inst' || w.draw === 'glow' || w.lit;

const v = new THREE.Vector3(), nm = new THREE.Matrix3();

/** Plain access to an attribute, interleaved or not: number c of vertex i is a[i * step + at + c] * k. */
function plain(attr) {
  const a = attr.isInterleavedBufferAttribute ? attr.data.array : attr.array;
  const k = attr.normalized ? 1 / { Uint16Array: 65535, Uint8Array: 255, Int8Array: 127, Int16Array: 32767 }[a.constructor.name] : 1;
  return { a, k, step: attr.isInterleavedBufferAttribute ? attr.data.stride : attr.itemSize, at: attr.offset ?? 0, size: attr.itemSize };
}

/** After the graphics card has it, the copy in memory is only a burden. */
function release() { this.array = null; }

/** One geometry of many pieces, sorted into cells. A lit vertex takes 40 bytes. */
function mergeGeometry(list, what) {
  let nv = 0, ni = 0;
  for (const it of list) { nv += it.o.geometry.attributes.position.count; ni += it.o.geometry.index.count; it.key = cellKey(it.what); }
  list.sort(byCell);
  const isPbr = what.draw === 'pbr', isGlow = what.draw === 'glow', lit = what.lit;
  const pos = new Float32Array(nv * 3), info = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
  const nor = lit || isPbr ? new Int16Array(nv * 4) : null, tint = isPbr || carriesTint(what) ? new Uint16Array(nv * 4) : null;
  const col = isPbr ? null : new Uint16Array(nv * 4);  // colours keep their 16 bits; the strength of a glow goes into aTint
  const cells = [];
  let a = 0, b = 0, key = null, cell = null;
  for (const { o, what: w, key: k } of list) {
    const g = o.geometry, P = plain(g.attributes.position), C = g.attributes.color && plain(g.attributes.color), M = nor && plain(g.attributes.normal), I = g.index.array;
    const n = g.attributes.position.count, row = placeIndex[w.room] ?? 0, flip = o.matrixWorld.determinant() < 0, e = o.matrixWorld.elements;
    if (k !== key) { cells.push(cell = { room: w.room, ceiling: w.ceiling, box: new THREE.Box3(), on: true, start: b, count: 0 }); key = k; }
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = i * P.step + P.at, q = (a + i) * 3, x = P.a[p] * P.k, y = P.a[p + 1] * P.k, z = P.a[p + 2] * P.k;
      const X = pos[q] = e[0] * x + e[4] * y + e[8] * z + e[12], Y = pos[q + 1] = e[1] * x + e[5] * y + e[9] * z + e[13], Z = pos[q + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (X < x0) x0 = X; if (X > x1) x1 = X;
      if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
      info[(a + i) * 4] = row; info[(a + i) * 4 + 1] = w.surface;
    }
    cell.box.expandByPoint(v.set(x0, y0, z0)).expandByPoint(v.set(x1, y1, z1));
    if (nor) {
      const f = nm.getNormalMatrix(o.matrixWorld).elements;
      for (let i = 0; i < n; i++) {
        const p = i * M.step + M.at, q = (a + i) * 4, x = M.a[p], y = M.a[p + 1], z = M.a[p + 2];
        const X = f[0] * x + f[3] * y + f[6] * z, Y = f[1] * x + f[4] * y + f[7] * z, Z = f[2] * x + f[5] * y + f[8] * z, s = 32767 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1);
        nor[q] = X * s; nor[q + 1] = Y * s; nor[q + 2] = Z * s;
      }
    }
    if (tint) {
      const [r, s, t] = (isGlow ? [w.glow, w.glow, w.glow] : w.tint).map(THREE.DataUtils.toHalfFloat);
      for (let q = a * 4; q < (a + n) * 4; q += 4) { tint[q] = r; tint[q + 1] = s; tint[q + 2] = t; }
    }
    if (col) {
      const m = C.k * 65535, bare = bareGloss(w) * 65535;
      for (let i = 0; i < n; i++) {
        const p = i * C.step + C.at, q = (a + i) * 4;
        col[q] = C.a[p] * m + 0.5; col[q + 1] = C.a[p + 1] * m + 0.5; col[q + 2] = C.a[p + 2] * m + 0.5;
        if (lit) col[q + 3] = C.size > 3 ? C.a[p + 3] * m + 0.5 : bare;
      }
    }
    const j = flip ? 2 : 1, l = flip ? 1 : 2;
    for (let i = 0; i < I.length; i += 3) { idx[b + i] = a + I[i]; idx[b + i + 1] = a + I[i + j]; idx[b + i + 2] = a + I[i + l]; }
    a += n;
    b += I.length;
    cell.count += I.length;
  }
  const g = new THREE.BufferGeometry(), set = (name, attr) => g.setAttribute(name, attr.onUpload(release));
  set('position', new THREE.BufferAttribute(pos, 3));
  set('aInfo', new THREE.BufferAttribute(info, 4));
  if (nor) set('normal', new THREE.BufferAttribute(nor, 4, true));
  if (tint) set('aTint', new THREE.Float16BufferAttribute(tint, 4));
  if (col) set('color', new THREE.BufferAttribute(col, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1).onUpload(release));
  g.boundingBox = cells.reduce((s, c) => s.union(c.box), new THREE.Box3());
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());      // three asks for it when it sorts, and the positions are gone by then
  return { g, cells };
}

/** The shared mesh with what differs per instance: tint (or strength of the glow), room, surface. */
function shareGeometry(src, flip, list) {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'color', 'normal', 'aSurface']) if (src.attributes[k]) g.setAttribute(k, src.attributes[k]);
  if (flip) {                                          // a mirrored instance turns its faces inside out: turn them back
    const a = Array.from(src.index.array);
    for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
    g.setIndex(new THREE.BufferAttribute(new src.index.array.constructor(a), 1));
  } else g.setIndex(src.index);
  const tint = new Float32Array(list.length * 3), info = new Uint8Array(list.length * 4);
  list.forEach(({ what: w }, i) => {
    tint.set(w.draw === 'glow' ? [w.glow, w.glow, w.glow] : w.tint, i * 3);
    info[i * 4] = placeIndex[w.room] ?? 0;
    info[i * 4 + 1] = w.surface;
    info[i * 4 + 2] = bareGloss(w) * 255;
  });
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
  g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
  return g;
}
