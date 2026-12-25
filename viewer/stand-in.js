// stand-in.js: test pieces for the light of lit pieces (contract.js, LIT). Loaded only by a page
// opened with #debug-lit. They go through the same path as a model file.
//   assembly hall and dark hall: gloss 0, 0.5, 1 from left to right, the same forms in both rooms
//   drill hall: a crowd, for the cost of instancing

import * as THREE from 'three';
import { ROOMS } from '../layout.js';
import { addPart } from './model.js';

function paint(g, rgb, gloss) {
  const n = g.attributes.position.count, k = gloss === null ? 3 : 4, a = new Uint16Array(n * k);
  for (let i = 0; i < n; i++) a.set([...rgb, gloss].slice(0, k).map(x => x * 65535), i * k);
  g.setAttribute('color', new THREE.BufferAttribute(a, k, true));
  g.deleteAttribute('uv');
  return g;
}

export function addStandIns(model) {
  const root = new THREE.Group(), room = id => ROOMS.find(r => r.id === id);
  const put = (g, r, x, y, z, extras, scale = [1, 1, 1]) => {
    const o = new THREE.Mesh(g);
    o.position.set(x, r.floorY + y, z);
    o.scale.set(...scale);
    o.userData = { room: r.id, tier: r.tier, ...extras };
    root.add(o);
  };
  const ball = [0, 0.5, 1].map(a => paint(new THREE.SphereGeometry(1, 48, 32), [0.30, 0.12, 0.05], a));
  const bare = paint(new THREE.SphereGeometry(1, 48, 32), [0.35, 0.36, 0.40], null);
  const bowl = paint(new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), [0.05, 0.25, 0.14], 0.5);
  for (const [id, tint] of [['assembly-hall', [0.80, 0.85, 0.75]], ['dark-hall', [0.05, 0.012, 0.010]]]) {
    const r = room(id), z = r.cz, lit = { lit: true, tint, surface: 'plain' };
    ball.forEach((g, i) => {
      const x = r.cx - 9 + i * 3;
      put(g, r, x, 5, z, { kind: 'inst', ...lit });
      put(paint(new THREE.CapsuleGeometry(0.7, 1.6, 12, 32), [0.10, 0.12, 0.30], i / 2), r, x, 1.7, z, { kind: 'solid', ...lit });
    });
    put(ball[2], r, r.cx, 5, z, { kind: 'inst', ...lit }, [-1, 1, 1]);                       // mirrored: must look like its neighbour on the left
    put(ball[2], r, r.cx, 1.7, z, { kind: 'inst', ...lit }, [0.6, 1.5, 0.6]);                // uneven scale
    put(bare, r, r.cx + 3, 5, z, { kind: 'inst', ...lit, surface: 'metal' });                // three components: default gloss of metal
    put(bare, r, r.cx + 3, 1.7, z, { kind: 'inst', ...lit });                                // the same without gloss
    put(bowl, r, r.cx + 6, 5, z, { kind: 'sheet', two: true, ...lit });                      // open, both sides
  }
  const r = room('drill-hall'), crowd = paint(new THREE.CapsuleGeometry(0.28, 1.2, 24, 54), [0.25, 0.20, 0.15], 0.4);
  for (let i = 0; i < 300; i++) put(crowd, r, r.x0 + 1.5 + (i % 25) * (r.w - 3) / 24, 0.9, r.z0 + 1.5 + Math.floor(i / 25) * (r.d - 3) / 11, { kind: 'inst', lit: true, tint: [0.7, 0.6, 0.5], surface: 'cloth' });
  addPart(model, 'stand-in', { scene: root, animations: [] });
}
